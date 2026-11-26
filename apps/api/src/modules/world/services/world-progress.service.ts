import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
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
  routeBadgeSparks,
  streakOf,
  unlocked,
  weekChallenges,
  weekIndex,
  weekStart,
  worldItem,
} from '@openathlete/shared';

import {
  startOfZonedDay,
  validTimeZone,
  zonedClock,
} from 'src/common/utils/time-zone';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  creditCap,
  heldRiding,
  paidRecord,
  plausibleEffort,
  plausibleRoute,
  rankOf,
  replayedEffort,
  riderName,
} from './world-rules';

/** Bests sent with a leaderboard, to place a time live */
const TIMES_SENT = 500;
/** Riders named around the player, either side */
const AROUND = 2;
/** How far back the streak is looked for, weeks */
const STREAK_WEEKS = 104;
const DAY_MS = 86_400_000;

interface RiderClock {
  /** The rider's IANA time zone, UTC when unknown */
  zone: string;
  /**
   * Their wall clock read as if it were UTC: the shared week and day
   * functions count in UTC, and so count in the rider's time
   */
  local: Date;
}
/** The dearest item a first visit keeps from what the rider wears */
const START_KEEPS_UP_TO = 600;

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

  /** A rider as the others see them: their nickname, else first name and initial */
  async shownName(userId: number): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { userId },
      select: {
        firstName: true,
        lastName: true,
        worldWallet: { select: { nickname: true } },
      },
    });
    if (!user) return null;
    return (
      user.worldWallet?.nickname ?? riderName(user.firstName, user.lastName)
    );
  }

  /** Chooses the name shown to the others, or goes back to the default */
  async rename(
    userId: number,
    nickname: string | null,
  ): Promise<WorldProgress> {
    // After the first visit's start, which makes the wallet
    const { count } = await this.prisma.worldWallet.updateMany({
      where: { userId },
      data: { nickname },
    });
    if (count === 0) throw new ConflictException('World not started');
    return this.progress(userId);
  }

  async progress(userId: number): Promise<WorldProgress> {
    const [wallet, purchases, badges, week, name] = await Promise.all([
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
      this.shownName(userId),
    ]);
    return {
      started: wallet !== null,
      name: name ?? '',
      nickname: wallet?.nickname ?? null,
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

  /**
   * The rider's own time: their days start at their midnight and their
   * weeks on their Monday, wherever the server is. A late ride in Paris or
   * Montréal counts for the day it was ridden on
   */
  private async clock(
    db: Tx | PrismaService,
    userId: number,
    now: Date,
  ): Promise<RiderClock> {
    const user = await db.user.findUnique({
      where: { userId },
      select: { timeZone: true },
    });
    const zone = validTimeZone(user?.timeZone);
    const { date, hour } = zonedClock(now, zone);
    return {
      zone,
      local: new Date(Date.parse(`${date}T00:00:00Z`) + hour * 3_600_000),
    };
  }

  /** What the week's riding adds up to, and the days that count, so far */
  private async tally(db: Tx | PrismaService, userId: number, at: RiderClock) {
    // Days are kept by their local date: the week's are found as such.
    // Efforts are kept by their instant: the week's own bounds, in time
    const start = weekStart(at.local);
    const end = new Date(start.getTime() + 7 * DAY_MS);
    const key = (day: Date) => day.toISOString().slice(0, 10);
    const from = startOfZonedDay(key(start), at.zone);
    const until = startOfZonedDay(key(end), at.zone);
    const [days, efforts] = await Promise.all([
      db.worldRideDay.findMany({
        where: {
          userId,
          day: { gte: new Date(start.getTime() - STREAK_WEEKS * 7 * DAY_MS) },
        },
      }),
      db.worldEffort.findMany({
        where: { userId, createdAt: { gte: from, lt: until } },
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
    return { tally, counted: counted.map((d) => d.day), end: until };
  }

  /** The week as the hub shows it: streak, days, the three challenges */
  private async week(
    db: Tx | PrismaService,
    userId: number,
    now: Date,
  ): Promise<WorldWeek> {
    const at = await this.clock(db, userId, now);
    const [{ tally, counted, end }, goals] = await Promise.all([
      this.tally(db, userId, at),
      db.worldGoal.findMany({
        where: { userId, goalId: { startsWith: `${weekIndex(at.local)}:` } },
        select: { goalId: true },
      }),
    ]);
    const reached = new Set(goals.map((g) => g.goalId));
    return {
      endsAt: end.toISOString(),
      days: tally.days,
      goalDays: STREAK_DAYS_PER_WEEK,
      streak: streakOf(counted, at.local),
      challenges: weekChallenges(at.local).map((challenge) => ({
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
    at: RiderClock,
  ): Promise<WorldCompleted[]> {
    const { tally } = await this.tally(tx, userId, at);
    const index = weekIndex(at.local);
    const due: WorldCompleted[] = weekChallenges(at.local)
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
      // What the free editor of before the shop offered: never an item
      // of a level or one to save for, whatever a client says it wears
      if (
        item &&
        item.price > 0 &&
        item.price <= START_KEEPS_UP_TO &&
        !item.level &&
        !item.dream &&
        !kept.has(item.kind)
      )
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
        // Riding before the first visit's start: the welcome all the same
        const created = await tx.worldWallet.create({
          data: {
            userId,
            sparks: SPARKS_WELCOME,
            lifetime: SPARKS_WELCOME,
            lastCreditAt: now,
          },
        });
        return {
          credited: 0,
          sparks: created.sparks,
          lifetime: created.lifetime,
          completed: [],
        };
      }
      const at = await this.clock(tx, userId, now);
      const day = dayOf(at.local);
      const today = await tx.worldRideDay.findUnique({
        where: { userId_day: { userId, day } },
        select: { sparks: true },
      });
      const credited = Math.min(
        dto.sparks,
        creditCap(wallet.lastCreditAt, now, today?.sparks ?? 0),
      );
      const riding = heldRiding(dto, wallet.lastCreditAt, now, credited);
      // Only if no other credit took this time meanwhile: two requests at
      // once would each be paid the same minutes
      const { count } = await tx.worldWallet.updateMany({
        where: { userId, lastCreditAt: wallet.lastCreditAt },
        data: {
          sparks: { increment: credited },
          lifetime: { increment: credited },
          lastCreditAt: now,
        },
      });
      if (count === 0)
        return {
          credited: 0,
          sparks: wallet.sparks,
          lifetime: wallet.lifetime,
          completed: [],
        };
      if (riding.ridingS > 0 || credited > 0) {
        await tx.worldRideDay.upsert({
          where: { userId_day: { userId, day } },
          create: { userId, day, ...riding, sparks: credited },
          update: {
            sparks: { increment: credited },
            ridingS: { increment: riding.ridingS },
            distanceM: { increment: riding.distanceM },
            ascentM: { increment: riding.ascentM },
          },
        });
      }
      const completed = await this.settle(tx, userId, at);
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
      create: {
        userId,
        sparks: sparks + SPARKS_WELCOME,
        lifetime: sparks + SPARKS_WELCOME,
        lastCreditAt: new Date(),
      },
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
      select: {
        userId: true,
        firstName: true,
        lastName: true,
        worldWallet: { select: { nickname: true } },
      },
    });
    const names = new Map(
      users.map((u) => [
        u.userId,
        u.worldWallet?.nickname ?? riderName(u.firstName, u.lastName),
      ]),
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
    if (!plausibleEffort(effort.segmentId, effort.timeMs))
      throw new UnprocessableEntityException('Implausible segment time');
    const last = await this.prisma.worldEffort.findFirst({
      where: { userId, segmentId: effort.segmentId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (replayedEffort(effort.timeMs, last?.createdAt ?? null, new Date()))
      throw new UnprocessableEntityException('Segment ridden too soon again');
    const before = await this.leaderboard(userId, effort.segmentId);
    const record = before.myBestMs === null || effort.timeMs < before.myBestMs;
    const paid = record && paidRecord(effort.timeMs, before.myBestMs);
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
      if (paid) await this.award(tx, userId, SPARKS_SEGMENT_RECORD);
      // A climb or a sprint may complete one of the week's challenges
      const completed = await this.settle(
        tx,
        userId,
        await this.clock(tx, userId, new Date()),
      );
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
      sparksAwarded: paid ? SPARKS_SEGMENT_RECORD : 0,
      sparks,
      leaderboard: after,
      completed,
    };
  }

  /** A route ridden in full: its badge once, and its Sparks */
  async badge(userId: number, dto: WorldBadgeDto): Promise<WorldBadgeResult> {
    if (!plausibleRoute(dto.routeId, dto.distanceM, dto.movingS))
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
      const worth = routeBadgeSparks(dto.routeId);
      const sparks = await this.award(tx, userId, worth);
      return { earned: true, sparksAwarded: worth, sparks };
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
