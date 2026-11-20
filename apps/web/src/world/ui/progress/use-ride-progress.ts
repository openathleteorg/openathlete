import { WorldAPI } from '@/api/world/world.api';
import { useWorldProgressQuery, worldKeys } from '@/api/world/world.hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { WorldLeaderboard } from '@openathlete/shared';

import type { IslandRoute } from '../../island/routes';
import { SegmentTimer, projectedTimeS } from '../../ride/segment-timer';
import { SparksMeter } from '../../ride/sparks';
import { routeLength } from '../../route/route';
import type { SegmentHud, SegmentOutcome } from './segment-panel';

/** A segment's card shows this far ahead of it, m */
const AHEAD_M = 800;
/** Sparks go to the server this often, s */
const CREDIT_EVERY_S = 60;

/** What the ride earned, for its summary */
export interface RideProgressSummary {
  sparks: number;
  records: SegmentOutcome[];
  badge: boolean;
}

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

  if (wallet.current === null && progress) wallet.current = progress.sparks;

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
    const due = meter.current.take();
    if (due <= 0) return;
    inFlight.current += due;
    void WorldAPI.credit(due)
      .then((result) => {
        wallet.current = result.sparks;
        queryClient.setQueryData(
          [worldKeys.progress],
          (old: typeof progress) =>
            old && { ...old, sparks: result.sparks, lifetime: result.lifetime },
        );
      })
      .catch(() => meter.current.giveBack(due))
      .finally(() => {
        inFlight.current -= due;
      });
  }, [queryClient]);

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
      void WorldAPI.effort({
        segmentId: placed.segment.id,
        timeMs,
        distanceM: placed.segment.lengthM,
        gainM: placed.segment.gainM,
        avgPowerW,
      })
        .then((result) => {
          boards.current.set(placed.segment.id, result.leaderboard);
          wallet.current = result.sparks;
          const done = { ...shown, result };
          bonus.current += result.sparksAwarded;
          if (result.record) records.current.set(placed.segment.id, done);
          setOutcome((current) => (current?.key === key ? done : current));
        })
        .catch(() =>
          setOutcome((current) =>
            current?.key === key ? { ...shown, result: false } : current,
          ),
        );
    },
    [],
  );

  /** A frame of riding: from (d0, t0) to (d1, t1) at a power */
  const step = useCallback(
    (d0: number, d1: number, t0: number, t1: number, powerW: number) => {
      const dt = t1 - t0;
      if (dt <= 0) return;
      meter.current.add(dt, powerW, ftpW);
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
          lengthM: length,
        })
          .then((result) => {
            wallet.current = result.sparks;
            if (!result.earned) return;
            badgeWon.current = true;
            bonus.current += result.sparksAwarded;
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
    [credit, ftpW, queryClient, route, sendEffort],
  );

  /** The HUD's view now: the segment card, the Sparks */
  const view = useCallback(
    (distanceM: number, timeS: number, speedMs: number, powerW: number) => {
      const live = timer.current.current();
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
    return {
      sparks: meter.current.total + bonus.current,
      records: [...records.current.values()],
      badge: badgeWon.current,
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
  };
}
