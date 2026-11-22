import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  SPARKS_ROUTE_BADGE,
  SPARKS_SEGMENT_RECORD,
  SPARKS_WEEK_GOAL,
  SPARKS_WELCOME,
  STREAK_DAYS_PER_WEEK,
  STREAK_DAY_MIN_S,
  type WorldBadgeDto,
  type WorldBadgeResult,
  type WorldCompleted,
  type WorldCreditDto,
  type WorldCreditResult,
  type WorldEffortDto,
  type WorldEffortResult,
  type WorldLeaderboard,
  type WorldProgress,
  type WorldWeek,
  type WorldWeekTally,
  challengeProgress,
  dayOf,
  levelOf,
  streakOf,
  unlocked,
  weekChallenges,
  weekIndex,
  weekStart,
  worldItem,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  creditCap,
  heldRiding,
  plausibleEffort,
  plausibleRoute,
  rankOf,
  riderName,
} from './world-rules';

/** Bests sent with a leaderboard, to place a time live */
const TIMES_SENT = 500;
/** Riders named around the player, either side */
const AROUND = 2;
/** How far back the streak is looked for, weeks */
const STREAK_WEEKS = 104;
const DAY_MS = 86_400_000;

type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

/**
 * A rider's progress in World: their Sparks, what they own, their badges,
 * their times on the segments and the leaderboards they make. Every rule
 * on what can be earned is the server's (see world-rules.ts): the game
 * shows the numbers, the server decides them.
 */
@Injectable()
export class WorldProgressService {
  constructor(private readonly prisma: PrismaService) {}

  async progress(userId: number): Promise<WorldProgress> {
    const [wallet, purchases, badges, week] = await Promise.all([
      this.prisma.worldWallet.findUnique({ where: { userId } }),
      this.prisma.worldPurchase.findMany({
        where: { userId },
        select: { itemId: true },
      }),
      this.prisma.worldBadge.findMany({
        where: { userId },
        select: { routeId: true, earnedAt: true },
        orderBy: { earnedAt: 'asc' },
      }),
      this.week(this.prisma, userId, new Date()),
    ]);
    return {
      started: wallet !== null,
      sparks: wallet?.sparks ?? 0,
      lifetime: wallet?.lifetime ?? 0,
      owned: purchases.map((p) => p.itemId),
      badges: badges.map((b) => ({
        routeId: b.routeId,
        earnedAt: b.earnedAt.toISOString(),
      })),
      level: levelOf(wallet?.lifetime ?? 0),
      week,
    };
  }

  /** What the week's riding adds up to, and the days that count, so far */
  private async tally(db: Tx | PrismaService, userId: number, now: Date) {
    const start = weekStart(now);
    const end = new Date(start.getTime() + 7 * DAY_MS);
    const [days, efforts] = await Promise.all([
      db.worldRideDay.findMany({
        where: {
          userId,
          day: { gte: new Date(start.getTime() - STREAK_WEEKS * 7 * DAY_MS) },
        },
      }),
      db.worldEffort.findMany({
        where: { userId, createdAt: { gte: start, lt: end } },
        select: { segmentId: true },
      }),
    ]);
    const thisWeek = days.filter((d) => d.day >= start && d.day < end);
    const counted = days.filter((d) => d.ridingS >= STREAK_DAY_MIN_S);
    const tally: WorldWeekTally = {
      distanceM: thisWeek.reduce((sum, d) => sum + d.distanceM, 0),
      ridingS: thisWeek.reduce((sum, d) => sum + d.ridingS, 0),
      ascentM: thisWeek.reduce((sum, d) => sum + d.ascentM, 0),
      climbs: efforts.filter((e) => e.segmentId.startsWith('climb:')).length,
      sprints: efforts.filter((e) => e.segmentId.startsWith('sprint:')).length,
      days: counted.filter((d) => d.day >= start && d.day < end).length,
    };
    return { tally, counted: counted.map((d) => d.day), end };
  }

  /** The week as the hub shows it: streak, days, the three challenges */
  private async week(
    db: Tx | PrismaService,
    userId: number,
    now: Date,
  ): Promise<WorldWeek> {
    const [{ tally, counted, end }, goals] = await Promise.all([
      this.tally(db, userId, now),
      db.worldGoal.findMany({
        where: { userId, goalId: { startsWith: `${weekIndex(now)}:` } },
        select: { goalId: true },
      }),
    ]);
    const reached = new Set(goals.map((g) => g.goalId));
    return {
      endsAt: end.toISOString(),
      days: tally.days,
      goalDays: STREAK_DAYS_PER_WEEK,
      streak: streakOf(counted, now),
      challenges: weekChallenges(now).map((challenge) => ({
        ...challenge,
        progress: challengeProgress(challenge.kind, tally),
        done: reached.has(challenge.id),
      })),
    };
  }

  /**
   * Pays the week's goals newly reached: each challenge and the week's
   * goal, once (a unique row per goal keeps two requests from paying twice)
   */
  private async settle(
    tx: Tx,
    userId: number,
    now: Date,
  ): Promise<WorldCompleted[]> {
    const { tally } = await this.tally(tx, userId, now);
    const index = weekIndex(now);
    const due: WorldCompleted[] = weekChallenges(now)
      .filter((c) => challengeProgress(c.kind, tally) >= c.target)
      .map((c) => ({
        id: c.id,
        kind: c.kind,
        target: c.target,
        sparks: c.sparks,
      }));
    if (tally.days >= STREAK_DAYS_PER_WEEK)
      due.push({
        id: `${index}:week`,
        kind: 'week',
        target: STREAK_DAYS_PER_WEEK,
        sparks: SPARKS_WEEK_GOAL,
      });
    const completed: WorldCompleted[] = [];
    for (const goal of due) {
      const { count } = await tx.worldGoal.createMany({
        data: [{ userId, goalId: goal.id, sparks: goal.sparks }],
        skipDuplicates: true,
      });
      if (count === 0) continue;
      await this.award(tx, userId, goal.sparks);
      completed.push(goal);
    }
    return completed;
  }

  /**
   * The first visit: a wallet with the welcome Sparks, and what the rider
   * already wears kept as theirs (one item per kind, from the catalogue),
   * so the shop takes nothing away. Once only
   */
  async start(userId: number, wearing: string[]): Promise<WorldProgress> {
    const kept = new Map<string, string>();
    for (const id of wearing) {
      const item = worldItem(id);
      if (item && item.price > 0 && !kept.has(item.kind))
        kept.set(item.kind, item.id);
    }
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.worldWallet.findUnique({ where: { userId } });
      if (existing) return;
      await tx.worldWallet.create({
        data: {
          userId,
          sparks: SPARKS_WELCOME,
          lifetime: SPARKS_WELCOME,
          lastCreditAt: new Date(),
        },
      });
      if (kept.size)
        await tx.worldPurchase.createMany({
          data: [...kept.values()].map((itemId) => ({
            userId,
            itemId,
            price: 0,
          })),
          skipDuplicates: true,
        });
    });
    return this.progress(userId);
  }

  /**
   * Sparks earned riding, held to what the time since the last allows; the
   * riding itself counted toward the week, and its goals paid
   */
  async credit(
    userId: number,
    dto: WorldCreditDto,
  ): Promise<WorldCreditResult> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const wallet = await tx.worldWallet.findUnique({ where: { userId } });
      if (!wallet) {
        const created = await tx.worldWallet.create({
          data: { userId, lastCreditAt: now },
        });
        return {
          credited: 0,
          sparks: created.sparks,
          lifetime: 0,
          completed: [],
        };
      }
      const credited = Math.min(
        dto.sparks,
        creditCap(wallet.lastCreditAt, now),
      );
      const riding = heldRiding(dto, wallet.lastCreditAt, now);
      await tx.worldWallet.update({
        where: { userId },
        data: {
          sparks: { increment: credited },
          lifetime: { increment: credited },
          lastCreditAt: now,
        },
      });
      if (riding.ridingS > 0) {
        const day = dayOf(now);
        await tx.worldRideDay.upsert({
          where: { userId_day: { userId, day } },
          create: { userId, day, ...riding },
          update: {
            ridingS: { increment: riding.ridingS },
            distanceM: { increment: riding.distanceM },
            ascentM: { increment: riding.ascentM },
          },
        });
      }
      const completed = await this.settle(tx, userId, now);
      const after = await tx.worldWallet.findUniqueOrThrow({
        where: { userId },
      });
      return {
        credited,
        sparks: after.sparks,
        lifetime: after.lifetime,
        completed,
      };
    });
  }

  /** Adds Sparks for a feat (a record, a badge): the wallet made if need be */
  private async award(tx: Tx, userId: number, sparks: number): Promise<number> {
    const wallet = await tx.worldWallet.upsert({
      where: { userId },
      create: { userId, sparks, lifetime: sparks, lastCreditAt: new Date() },
      update: {
        sparks: { increment: sparks },
        lifetime: { increment: sparks },
      },
    });
    return wallet.sparks;
  }

  /** Each rider's best on a segment, fastest first */
  private async bests(segmentId: string) {
    const groups = await this.prisma.worldEffort.groupBy({
      by: ['userId'],
      where: { segmentId },
      _min: { timeMs: true },
    });
    return groups
      .map((g) => ({ userId: g.userId, timeMs: g._min.timeMs! }))
      .sort((a, b) => a.timeMs - b.timeMs || a.userId - b.userId);
  }

  async leaderboard(
    userId: number,
    segmentId: string,
  ): Promise<WorldLeaderboard> {
    const bests = await this.bests(segmentId);
    const times = bests.map((b) => b.timeMs);
    const mine = bests.find((b) => b.userId === userId) ?? null;
    const myRank = mine ? rankOf(times, mine.timeMs) : null;
    // The podium, and the riders just ahead of and behind the player
    const shown = new Set<number>();
    bests.slice(0, 3).forEach((_, i) => shown.add(i));
    if (mine) {
      const at = bests.indexOf(mine);
      for (let i = at - AROUND; i <= at + AROUND; i += 1)
        if (i >= 0 && i < bests.length) shown.add(i);
    }
    const indices = [...shown].sort((a, b) => a - b);
    const users = await this.prisma.user.findMany({
      where: { userId: { in: indices.map((i) => bests[i].userId) } },
      select: { userId: true, firstName: true, lastName: true },
    });
    const names = new Map(
      users.map((u) => [u.userId, riderName(u.firstName, u.lastName)]),
    );
    return {
      segmentId,
      riders: bests.length,
      times: times.slice(0, TIMES_SENT),
      myBestMs: mine?.timeMs ?? null,
      myRank,
      rows: indices.map((i) => ({
        rank: rankOf(times, bests[i].timeMs),
        name: names.get(bests[i].userId) ?? '',
        timeMs: bests[i].timeMs,
        me: bests[i].userId === userId,
      })),
    };
  }

  leaderboards(userId: number, segmentIds: string[]) {
    return Promise.all(
      [...new Set(segmentIds)].map((id) => this.leaderboard(userId, id)),
    );
  }

  /**
   * A segment ridden: kept if a rider could have ridden it; a record pays
   * Sparks. Returns where it puts the rider, before and now
   */
  async effort(
    userId: number,
    effort: WorldEffortDto,
  ): Promise<WorldEffortResult> {
    if (!plausibleEffort(effort))
      throw new UnprocessableEntityException('Implausible segment time');
    const before = await this.leaderboard(userId, effort.segmentId);
    const record = before.myBestMs === null || effort.timeMs < before.myBestMs;
    const { sparks, completed } = await this.prisma.$transaction(async (tx) => {
      await tx.worldEffort.create({
        data: {
          userId,
          segmentId: effort.segmentId,
          timeMs: effort.timeMs,
          avgPowerW:
            effort.avgPowerW === null ? null : Math.round(effort.avgPowerW),
        },
      });
      if (record) await this.award(tx, userId, SPARKS_SEGMENT_RECORD);
      // A climb or a sprint may complete one of the week's challenges
      const completed = await this.settle(tx, userId, new Date());
      const wallet = await tx.worldWallet.findUnique({ where: { userId } });
      return { sparks: wallet?.sparks ?? 0, completed };
    });
    const after = await this.leaderboard(userId, effort.segmentId);
    return {
      record,
      previousBestMs: before.myBestMs,
      previousRank: before.myRank,
      rank: rankOf(after.times, effort.timeMs),
      riders: after.riders,
      sparksAwarded: record ? SPARKS_SEGMENT_RECORD : 0,
      sparks,
      leaderboard: after,
      completed,
    };
  }

  /** A route ridden in full: its badge once, and its Sparks */
  async badge(userId: number, dto: WorldBadgeDto): Promise<WorldBadgeResult> {
    if (!plausibleRoute(dto.distanceM, dto.movingS, dto.lengthM))
      throw new UnprocessableEntityException('Route not ridden in full');
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.worldBadge.findUnique({
        where: { userId_routeId: { userId, routeId: dto.routeId } },
      });
      if (existing) {
        const wallet = await tx.worldWallet.findUnique({ where: { userId } });
        return { earned: false, sparksAwarded: 0, sparks: wallet?.sparks ?? 0 };
      }
      await tx.worldBadge.create({ data: { userId, routeId: dto.routeId } });
      const sparks = await this.award(tx, userId, SPARKS_ROUTE_BADGE);
      return { earned: true, sparksAwarded: SPARKS_ROUTE_BADGE, sparks };
    });
  }

  /** Buys an item: the Sparks taken only if there are enough */
  async purchase(userId: number, itemId: string): Promise<WorldProgress> {
    const item = worldItem(itemId);
    if (!item) throw new NotFoundException('Unknown item');
    if (item.price === 0) return this.progress(userId);
    const wallet = await this.prisma.worldWallet.findUnique({
      where: { userId },
    });
    if (!unlocked(item, levelOf(wallet?.lifetime ?? 0).level))
      throw new ConflictException('Level too low');
    await this.prisma.$transaction(async (tx) => {
      const owned = await tx.worldPurchase.findUnique({
        where: { userId_itemId: { userId, itemId } },
      });
      if (owned) throw new ConflictException('Already owned');
      // Taken only if the balance holds it: no race spends twice
      const { count } = await tx.worldWallet.updateMany({
        where: { userId, sparks: { gte: item.price } },
        data: { sparks: { decrement: item.price } },
      });
      if (count === 0) throw new ConflictException('Not enough Sparks');
      await tx.worldPurchase.create({
        data: { userId, itemId, price: item.price },
      });
    });
    return this.progress(userId);
  }
}
