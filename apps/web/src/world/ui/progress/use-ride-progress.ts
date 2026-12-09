import { WorldAPI } from '@/api/world/world.api';
import { useWorldProgressQuery, worldKeys } from '@/api/world/world.hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  SPARKS_CREDIT_WINDOW_MIN,
  SPARKS_MAX_PER_MINUTE,
  WORLD_CATALOGUE,
  type WorldCompleted,
  type WorldItem,
  type WorldLeaderboard,
  levelOf,
} from '@openathlete/shared';

import type { IslandRoute } from '../../island/routes';
import { SegmentTimer, projectedTimeS } from '../../ride/segment-timer';
import { SparksMeter } from '../../ride/sparks';
import { routeLength } from '../../route/route';
import {
  playRecord,
  playSegmentFinish,
  playSegmentStart,
  playSparks,
} from '../../sounds';
import type { SegmentHud, SegmentOutcome } from './segment-panel';

/** A segment's card shows this far ahead of it, m */
const AHEAD_M = 800;
/** Sparks go to the server this often, s */
const CREDIT_EVERY_S = 60;
/** What one credit carries at most: the server's window */
const CREDIT_MAX_RIDING_S = SPARKS_CREDIT_WINDOW_MIN * 60;
const CREDIT_MAX_SPARKS = SPARKS_CREDIT_WINDOW_MIN * SPARKS_MAX_PER_MINUTE;

/** What the ride earned, for its summary */
export interface RideProgressSummary {
  sparks: number;
  records: SegmentOutcome[];
  badge: boolean;
  /** The week's goals the ride reached */
  goals: WorldCompleted[];
  /** Lifetime Sparks at the start and the end: the level's bar moving */
  lifetimeBefore: number | null;
  lifetimeAfter: number | null;
}

/** What comes up over the ride, one at a time */
export type Celebration =
  | { kind: 'level'; key: number; level: number; rewards: WorldItem[] }
  | { kind: 'goal'; key: number; goal: WorldCompleted };

/** Riding not yet sent with a credit: for the week's challenges */
interface Riding {
  ridingS: number;
  distanceM: number;
  ascentM: number;
}
const NO_RIDING: Riding = { ridingS: 0, distanceM: 0, ascentM: 0 };

/**
 * The ride's progress, as it goes: the segments timed and sent, the
 * leaderboards they are placed on, the Sparks earned and credited every
 * minute, the route's badge when it is ridden in full. The ride loop
 * feeds it each frame (`step`) and reads it at the HUD's rate (`view`);
 * the cards and the celebrations come out as state. Nothing here stops the
 * ride: offline, the times stay on the screen and the Sparks wait.
 */
export function useRideProgress(route: IslandRoute, ftpW: number | null) {
  const queryClient = useQueryClient();
  const { data: progress } = useWorldProgressQuery();
  const timer = useRef(
    new SegmentTimer(route.segments, route.loop ? routeLength(route) : null),
  );
  const meter = useRef(new SparksMeter());
  const boards = useRef(new Map<string, WorldLeaderboard>());
  /** The wallet as the server last said, and what was sent since */
  const wallet = useRef<number | null>(null);
  const inFlight = useRef(0);
  const peak = useRef(0);
  const sinceCredit = useRef(0);
  const badgeAsked = useRef(false);
  /** The ride's records, by segment: a segment ridden twice keeps its best */
  const records = useRef(new Map<string, SegmentOutcome>());
  /** Sparks paid on top of the riding: records, the badge */
  const bonus = useRef(0);
  const badgeWon = useRef(false);
  const [outcome, setOutcome] = useState<SegmentOutcome | null>(null);
  const [badge, setBadge] = useState<{ sparks: number } | null>(null);
  const riding = useRef<Riding>({ ...NO_RIDING });
  /** The segment under way, as last seen: its start is heard once */
  const started = useRef<string | null>(null);
  /** Lifetime Sparks, as last known: the level comes from it */
  const lifetime = useRef<number | null>(null);
  const lifetimeAtStart = useRef<number | null>(null);
  const level = useRef<number | null>(null);
  const goals = useRef<WorldCompleted[]>([]);
  const [celebrations, setCelebrations] = useState<Celebration[]>([]);

  if (wallet.current === null && progress) wallet.current = progress.sparks;
  if (lifetime.current === null && progress) {
    lifetime.current = progress.lifetime;
    lifetimeAtStart.current = progress.lifetime;
    level.current = progress.level.level;
  }

  /**
   * Sparks earned (or paid) and goals reached, as the server said: a level
   * crossed comes up with what it opens, each goal with its Sparks
   */
  const earned = useCallback(
    (result: {
      lifetime?: number;
      paid?: number;
      completed?: WorldCompleted[];
    }) => {
      if (lifetime.current === null) return;
      const completed = result.completed ?? [];
      lifetime.current =
        result.lifetime ??
        lifetime.current +
          (result.paid ?? 0) +
          completed.reduce((sum, goal) => sum + goal.sparks, 0);
      const now = levelOf(lifetime.current).level;
      const shown: Celebration[] = completed.map((goal) => ({
        kind: 'goal',
        key: performance.now() + Math.random(),
        goal,
      }));
      goals.current.push(...completed);
      if (level.current !== null && now > level.current) {
        const from = level.current;
        shown.unshift({
          kind: 'level',
          key: performance.now(),
          level: now,
          rewards: WORLD_CATALOGUE.filter(
            (item) => item.level && item.level > from && item.level <= now,
          ),
        });
      }
      level.current = now;
      if (shown.length) setCelebrations((queue) => [...queue, ...shown]);
      if (completed.length || shown.length)
        void queryClient.invalidateQueries({ queryKey: [worldKeys.progress] });
    },
    [queryClient],
  );

  // The leaderboards of every segment on the route, once at the start
  useEffect(() => {
    const ids = [...new Set(route.segments.map((s) => s.segment.id))];
    if (!ids.length) return;
    let cancelled = false;
    void WorldAPI.leaderboards(ids)
      .then((list) => {
        if (cancelled) return;
        for (const board of list) boards.current.set(board.segmentId, board);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [route]);

  const credit = useCallback(() => {
    // No more than the server takes at once: after a while offline the
    // rest goes with the next credits, instead of being refused whole
    const taken = meter.current.take();
    const due = Math.min(taken, CREDIT_MAX_SPARKS);
    meter.current.giveBack(taken - due);
    const all = riding.current;
    const share = Math.min(1, CREDIT_MAX_RIDING_S / Math.max(all.ridingS, 1));
    const ridden = {
      ridingS: all.ridingS * share,
      distanceM: all.distanceM * share,
      ascentM: all.ascentM * share,
    };
    if (due <= 0 && ridden.ridingS <= 0) return;
    riding.current = {
      ridingS: all.ridingS - ridden.ridingS,
      distanceM: all.distanceM - ridden.distanceM,
      ascentM: all.ascentM - ridden.ascentM,
    };
    inFlight.current += due;
    void WorldAPI.credit({ sparks: due, ...ridden })
      .then((result) => {
        wallet.current = result.sparks;
        if (result.credited > 0) playSparks();
        queryClient.setQueryData(
          [worldKeys.progress],
          (old: typeof progress) =>
            old && {
              ...old,
              sparks: result.sparks,
              lifetime: result.lifetime,
              level: levelOf(result.lifetime),
            },
        );
        earned({ lifetime: result.lifetime, completed: result.completed });
      })
      .catch(() => {
        meter.current.giveBack(due);
        // Counted with the next credit
        riding.current = {
          ridingS: riding.current.ridingS + ridden.ridingS,
          distanceM: riding.current.distanceM + ridden.distanceM,
          ascentM: riding.current.ascentM + ridden.ascentM,
        };
      })
      .finally(() => {
        inFlight.current -= due;
      });
  }, [earned, queryClient]);

  const sendEffort = useCallback(
    (placed: SegmentOutcome['placed'], timeMs: number, avgPowerW: number) => {
      const key = performance.now();
      const shown: SegmentOutcome = {
        key,
        placed,
        timeMs,
        avgPowerW,
        result: null,
      };
      setOutcome(shown);
      playSegmentFinish();
      void WorldAPI.effort({
        segmentId: placed.segment.id,
        timeMs,
        avgPowerW,
      })
        .then((result) => {
          boards.current.set(placed.segment.id, result.leaderboard);
          wallet.current = result.sparks;
          const done = { ...shown, result };
          bonus.current += result.sparksAwarded;
          earned({ paid: result.sparksAwarded, completed: result.completed });
          if (result.record) {
            records.current.set(placed.segment.id, done);
            playRecord();
          }
          setOutcome((current) => (current?.key === key ? done : current));
        })
        .catch(() =>
          setOutcome((current) =>
            current?.key === key ? { ...shown, result: false } : current,
          ),
        );
    },
    [earned],
  );

  /**
   * A frame of riding: from (d0, t0) to (d1, t1) at a power, climbing
   * `climbedM` meanwhile
   */
  const step = useCallback(
    (
      d0: number,
      d1: number,
      t0: number,
      t1: number,
      powerW: number,
      climbedM: number,
    ) => {
      const dt = t1 - t0;
      if (dt <= 0) return;
      meter.current.add(dt, powerW, ftpW);
      // Riding is pedalling or rolling: a bike left standing counts for
      // nothing toward the week
      if (powerW > 0 || d1 > d0) riding.current.ridingS += dt;
      riding.current.distanceM += Math.max(0, d1 - d0);
      riding.current.ascentM += Math.max(0, climbedM);
      for (const finish of timer.current.update(d0, d1, t0, t1, powerW))
        sendEffort(finish.placed, finish.timeMs, finish.avgPowerW);
      sinceCredit.current += dt;
      if (sinceCredit.current >= CREDIT_EVERY_S) {
        sinceCredit.current = 0;
        credit();
      }
      // The route ridden in full: its badge, once a ride
      const length = routeLength(route);
      if (!badgeAsked.current && d1 >= length) {
        badgeAsked.current = true;
        void WorldAPI.badge({
          routeId: route.definition.id,
          distanceM: d1,
          movingS: t1,
        })
          .then((result) => {
            wallet.current = result.sparks;
            if (!result.earned) return;
            badgeWon.current = true;
            bonus.current += result.sparksAwarded;
            earned({ paid: result.sparksAwarded });
            setBadge({ sparks: result.sparksAwarded });
            void queryClient.invalidateQueries({
              queryKey: [worldKeys.progress],
            });
          })
          .catch(() => {
            badgeAsked.current = false;
          });
      }
    },
    [credit, earned, ftpW, queryClient, route, sendEffort],
  );

  /** The HUD's view now: the segment card, the Sparks */
  const view = useCallback(
    (distanceM: number, timeS: number, speedMs: number, powerW: number) => {
      const live = timer.current.current();
      // A segment just begun: the start's call, once
      const liveKey = live ? `${live.placed.segment.id}@${live.startM}` : null;
      if (liveKey !== started.current) {
        if (liveKey) playSegmentStart();
        started.current = liveKey;
      }
      let segment: SegmentHud | null = null;
      if (live) {
        const elapsedS = timeS - live.startS;
        const doneM = distanceM - live.startM;
        segment = {
          phase: 'live',
          placed: live.placed,
          elapsedS,
          doneM,
          projectedS: projectedTimeS(
            elapsedS,
            doneM,
            live.placed.segment.lengthM,
            speedMs,
          ),
          board: boards.current.get(live.placed.segment.id) ?? null,
        };
      } else {
        const next = timer.current.ahead(distanceM, AHEAD_M);
        if (next)
          segment = {
            phase: 'ahead',
            placed: next.placed,
            inM: next.inM,
            board: boards.current.get(next.placed.segment.id) ?? null,
          };
      }
      // Earned but not yet credited, and on its way. Never shown going
      // down: the server may round a credit a Spark lower than it was
      // counted here, and a counter going back reads as a penalty
      peak.current = Math.max(
        peak.current,
        (wallet.current ?? 0) + meter.current.unsent + inFlight.current,
      );
      return {
        segment,
        sparks: {
          balance: peak.current,
          earned: meter.current.total,
          rate: meter.current.rate(powerW, ftpW),
        },
      };
    },
    [ftpW],
  );

  /** The ride ends: what is left of the Sparks goes now */
  const finish = useCallback((): RideProgressSummary => {
    credit();
    const goalSparks = goals.current.reduce((sum, g) => sum + g.sparks, 0);
    return {
      sparks: meter.current.total + bonus.current + goalSparks,
      records: [...records.current.values()],
      badge: badgeWon.current,
      goals: [...goals.current],
      lifetimeBefore: lifetimeAtStart.current,
      // What the last credit, on its way, will bring
      lifetimeAfter:
        lifetime.current === null
          ? null
          : lifetime.current + meter.current.unsent + inFlight.current,
    };
  }, [credit]);

  return {
    step,
    view,
    finish,
    outcome,
    dismissOutcome: useCallback(() => setOutcome(null), []),
    badge,
    dismissBadge: useCallback(() => setBadge(null), []),
    celebration: celebrations[0] ?? null,
    dismissCelebration: useCallback(
      () => setCelebrations((queue) => queue.slice(1)),
      [],
    ),
  };
}
