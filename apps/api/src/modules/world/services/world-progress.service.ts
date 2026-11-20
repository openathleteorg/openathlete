import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  SPARKS_ROUTE_BADGE,
  SPARKS_SEGMENT_RECORD,
  SPARKS_WELCOME,
  type WorldBadgeDto,
  type WorldBadgeResult,
  type WorldCreditResult,
  type WorldEffortDto,
  type WorldEffortResult,
  type WorldLeaderboard,
  type WorldProgress,
  worldItem,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  creditCap,
  plausibleEffort,
  plausibleRoute,
  rankOf,
  riderName,
} from './world-rules';

/** Bests sent with a leaderboard, to place a time live */
const TIMES_SENT = 500;
/** Riders named around the player, either side */
const AROUND = 2;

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
    const [wallet, purchases, badges] = await Promise.all([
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
    };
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

  /** Sparks earned riding, held to what the time since the last allows */
  async credit(userId: number, sparks: number): Promise<WorldCreditResult> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const wallet = await tx.worldWallet.findUnique({ where: { userId } });
      if (!wallet) {
        const created = await tx.worldWallet.create({
          data: { userId, lastCreditAt: now },
        });
        return { credited: 0, sparks: created.sparks, lifetime: 0 };
      }
      const credited = Math.min(sparks, creditCap(wallet.lastCreditAt, now));
      const updated = await tx.worldWallet.update({
        where: { userId },
        data: {
          sparks: { increment: credited },
          lifetime: { increment: credited },
          lastCreditAt: now,
        },
      });
      return {
        credited,
        sparks: updated.sparks,
        lifetime: updated.lifetime,
      };
    });
  }

  /** Adds Sparks for a feat (a record, a badge): the wallet made if need be */
  private async award(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    userId: number,
    sparks: number,
  ): Promise<number> {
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
    const sparks = await this.prisma.$transaction(async (tx) => {
      await tx.worldEffort.create({
        data: {
          userId,
          segmentId: effort.segmentId,
          timeMs: effort.timeMs,
          avgPowerW:
            effort.avgPowerW === null ? null : Math.round(effort.avgPowerW),
        },
      });
      if (record) return this.award(tx, userId, SPARKS_SEGMENT_RECORD);
      const wallet = await tx.worldWallet.findUnique({ where: { userId } });
      return wallet?.sparks ?? 0;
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
