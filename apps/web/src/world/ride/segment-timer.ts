import type { RouteSegment } from '../island/segments';

/** A segment under way */
export interface LiveSegment {
  placed: RouteSegment;
  /** Ride time it started at, s (pauses left out) */
  startS: number;
  /** m along the route it started at (this lap's) */
  startM: number;
  /** Energy so far, J: its average power at the end */
  energyJ: number;
}

/** A segment ridden in full */
export interface SegmentFinish {
  placed: RouteSegment;
  timeMs: number;
  avgPowerW: number;
}

/** Where a segment is ahead: the next to reach */
export interface SegmentAhead {
  placed: RouteSegment;
  /** m to its start */
  inM: number;
}

/**
 * Times the route's segments as the rider rides them: started and finished
 * the instant the line is crossed, between two frames as much as on one
 * (the crossing time interpolated), on every lap of a loop. Pure: fed the
 * ride's distance and time, so tested with chosen numbers.
 */
export class SegmentTimer {
  private readonly live = new Map<string, LiveSegment>();

  constructor(
    private readonly placed: RouteSegment[],
    /** A loop's length: segments come round again every lap */
    private readonly lap: number | null,
  ) {}

  /** Each segment's occurrences near a distance: its lap's, the ones round it */
  private occurrences(distanceM: number) {
    if (!this.lap) return this.placed.map((placed) => ({ placed, offset: 0 }));
    const k = Math.floor(distanceM / this.lap);
    return [k - 1, k, k + 1].flatMap((n) =>
      this.placed.map((placed) => ({ placed, offset: n * this.lap! })),
    );
  }

  /**
   * A step of the ride, from (d0, t0) to (d1, t1), at a power: the
   * segments finished in it
   */
  update(
    d0: number,
    d1: number,
    t0: number,
    t1: number,
    powerW: number,
  ): SegmentFinish[] {
    const finished: SegmentFinish[] = [];
    if (d1 <= d0) return finished;
    const at = (d: number) => t0 + ((d - d0) / (d1 - d0)) * (t1 - t0);
    for (const live of this.live.values())
      live.energyJ += Math.max(0, powerW) * (t1 - t0);
    for (const { placed, offset } of this.occurrences(d1)) {
      const start = placed.startM + offset;
      const end = placed.endM + offset;
      const key = `${placed.segment.id}@${offset}`;
      const live = this.live.get(key);
      if (live && d0 < end && d1 >= end) {
        const timeS = at(end) - live.startS;
        // Only the part of the step inside the segment counts its energy
        live.energyJ -= Math.max(0, powerW) * (t1 - at(end));
        finished.push({
          placed,
          timeMs: Math.round(timeS * 1000),
          avgPowerW: Math.round(live.energyJ / Math.max(0.001, timeS)),
        });
        this.live.delete(key);
      }
      if (d0 < start && d1 >= start) {
        const startS = at(start);
        this.live.set(key, {
          placed,
          startS,
          startM: start,
          energyJ: Math.max(0, powerW) * (t1 - startS),
        });
      }
    }
    return finished;
  }

  /** The segment under way, if any: the one started last */
  current(): LiveSegment | null {
    let latest: LiveSegment | null = null;
    for (const live of this.live.values())
      if (!latest || live.startS > latest.startS) latest = live;
    return latest;
  }

  /** The next segment to start ahead of a distance, within a reach */
  ahead(distanceM: number, reachM: number): SegmentAhead | null {
    let best: SegmentAhead | null = null;
    for (const { placed, offset } of this.occurrences(distanceM)) {
      const inM = placed.startM + offset - distanceM;
      if (inM <= 0 || inM > reachM) continue;
      if (!best || inM < best.inM) best = { placed, inM };
    }
    return best;
  }
}

/**
 * The finishing time a segment under way points to: the time so far, and
 * the rest at a speed between the average so far and the speed now (the
 * average alone lags a change of pace, the speed now jumps)
 */
export function projectedTimeS(
  elapsedS: number,
  doneM: number,
  lengthM: number,
  speedMs: number,
): number {
  const left = Math.max(0, lengthM - doneM);
  if (left === 0) return elapsedS;
  const average = elapsedS > 0.5 ? doneM / elapsedS : speedMs;
  const pace = Math.max(0.5, average * 0.5 + speedMs * 0.5);
  return elapsedS + left / pace;
}

/** Where a time would rank among the riders' bests (fastest first) */
export function rankAmong(times: number[], timeMs: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (times[mid] < timeMs) low = mid + 1;
    else high = mid;
  }
  return low + 1;
}
