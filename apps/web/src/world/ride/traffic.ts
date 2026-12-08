/**
 * The riders on a road and how they share it: who rides in whose wheel,
 * who passes, and on which side. Everyone rides on the riding line (the
 * right lane's middle) by default; a rider closing on a slower one moves
 * out to the left to pass, comes back in once well clear, and, when the
 * way out is taken, sits in the wheel instead (a bot slows to it; the
 * player and the other real riders, whose speed is their own, overlap
 * rather than stop). Nobody swerves: a lane change is a smooth S, its
 * sideways speed limited by the forward one, as a bike turns.
 *
 * Offsets are across the riding line, m, positive to the right.
 */

export type TrafficKind = 'player' | 'remote' | 'bot';

export interface TrafficRider {
  id: string;
  kind: TrafficKind;
  /** Along the route, m (folded onto the lap by the caller for a loop) */
  distance: number;
  /** m/s */
  speed: number;
  /** Where the rider rides when the road is theirs */
  home: number;
}

interface Lane {
  offset: number;
  /** m/s sideways */
  drift: number;
  target: number;
  /** Who this rider is passing, until well clear of them */
  passing: string | null;
}

/** The road's room across the riding line, m: the left lane to the shoulder */
const LEFTMOST = -2.6;
const RIGHTMOST = 0.9;
/** One rider's width on the road, with room to spare, m */
const WIDTH = 0.75;
/** How far out a rider passes: a bike's width and a little more, m */
const PASS = 1.3;
/** Back in once this far ahead of the one passed, m */
const CLEAR = 4;
/** The spring of a lane change: rad/s, critically damped */
const STEER = 1.5;

/** Distance of b ahead of a, m, the shorter way round a lap */
function ahead(a: number, b: number, lap: number | null) {
  const d = b - a;
  if (!lap) return d;
  return d - Math.round(d / lap) * lap;
}

/**
 * The draft a rider gets from those ahead, as the share of the drag left
 * (1: none). Right behind one rider the drag falls by about 27 % (Blocken
 * et al., 2013, "CFD simulations of the aerodynamic drag of two drafting
 * cyclists", Computers & Fluids 71), the wheels almost touching; the
 * shelter fades as the gap between the wheels opens (2.6 m decay, ours)
 * and with the sideways offset (gone at a bike's width). Gaps are between
 * the riders' middles: a bike's length apart, the wheels touch. A line of riders shelters more: each further one adds half its
 * own, to 35 % at most. See physics/SOURCES.md.
 */
/** A bike's length, m */
const BIKE = 1.75;

export function draftFactor(gaps: { gap: number; offset: number }[]): number {
  const shelters = gaps
    .filter(({ gap }) => gap > 0.5 && gap < 14)
    .map(
      ({ gap, offset }) =>
        0.27 *
        Math.exp(-Math.max(0, gap - BIKE - 0.15) / 2.6) *
        Math.max(0, 1 - Math.abs(offset) / 0.9),
    )
    .filter((shelter) => shelter > 0.005)
    .sort((a, b) => b - a);
  const saving = shelters.reduce(
    (sum, shelter, i) => sum + (i === 0 ? shelter : shelter * 0.5),
    0,
  );
  return 1 - Math.min(0.35, saving);
}

/** In a wheel: m behind it, between the middles (wheels ~35 cm apart), and the speed that closes in to it, gently */
const WHEEL = 2.1;
const follow = (speed: number, gap: number) =>
  Math.max(0, speed + Math.max(-1, Math.min(2, (gap - WHEEL) * 0.6)));

export class Traffic {
  private readonly lanes = new Map<string, Lane>();
  /** The speed each bot may ride at: capped while in a wheel */
  private readonly caps = new Map<string, number>();
  private riders: TrafficRider[] = [];
  private lap: number | null = null;

  /** A loop's length: gaps are measured the shorter way round */
  setLap(lap: number | null) {
    this.lap = lap;
  }

  /** Where a rider is across the road now, m */
  offset(id: string) {
    return this.lanes.get(id)?.offset ?? 0;
  }

  /** Sideways speed, m/s: the bike leans and points where it goes */
  drift(id: string) {
    return this.lanes.get(id)?.drift ?? 0;
  }

  /** The most a bot may ride at now; Infinity when the road is open */
  cap(id: string) {
    return this.caps.get(id) ?? Infinity;
  }

  /** The drag left to a rider by those ahead (see draftFactor) */
  draft(id: string): number {
    const me = this.riders.find((rider) => rider.id === id);
    if (!me) return 1;
    const offset = this.offset(id);
    return draftFactor(
      this.riders
        .filter((other) => other.id !== id)
        .map((other) => ({
          gap: ahead(me.distance, other.distance, this.lap),
          offset: this.offset(other.id) - offset,
        })),
    );
  }

  /** Is this stretch of a lane free of everyone but `except`? */
  private clear(
    of: TrafficRider,
    offset: number,
    from: number,
    to: number,
    except: Set<string>,
  ) {
    return this.riders.every((other) => {
      if (other.id === of.id || except.has(other.id)) return true;
      const gap = ahead(of.distance, other.distance, this.lap);
      if (gap < from || gap > to) return true;
      return Math.abs(this.offset(other.id) - offset) > WIDTH;
    });
  }

  update(riders: TrafficRider[], dtS: number) {
    this.riders = riders;
    const present = new Set(riders.map((rider) => rider.id));
    for (const id of this.lanes.keys())
      if (!present.has(id)) {
        this.lanes.delete(id);
        this.caps.delete(id);
      }
    for (const rider of riders)
      if (!this.lanes.has(rider.id))
        this.lanes.set(rider.id, {
          offset: rider.home,
          drift: 0,
          target: rider.home,
          passing: null,
        });

    for (const rider of riders) {
      const lane = this.lanes.get(rider.id)!;
      this.caps.delete(rider.id);
      // The nearest rider ahead on this rider's line, closing on them
      let blocker: TrafficRider | null = null;
      let blockerGap = Infinity;
      for (const other of riders) {
        if (other.id === rider.id) continue;
        const gap = ahead(rider.distance, other.distance, this.lap);
        // Out at the last moment it is safe: a lane change clears a bike's
        // width in about 1.3 s, so the gap must outlast it at the closing
        // speed. Until then the rider sits in the wheel, in its draft
        const look = 2.2 + Math.max(0, rider.speed - other.speed) * 1.5;
        if (gap <= 0.2 || gap > look || gap >= blockerGap) continue;
        if (Math.abs(this.offset(other.id) - lane.offset) > WIDTH) continue;
        blocker = other;
        blockerGap = gap;
      }

      if (lane.passing) {
        const passed = riders.find((other) => other.id === lane.passing);
        const behind = passed
          ? -ahead(rider.distance, passed.distance, this.lap)
          : Infinity;
        // Well past them, and the line clear: back in
        if (
          behind > CLEAR &&
          this.clear(rider, rider.home, -2, 10, new Set())
        ) {
          lane.passing = null;
          lane.target = rider.home;
        }
      }

      if (blocker && rider.speed > blocker.speed + 0.15) {
        const except = new Set([blocker.id]);
        const out = this.offset(blocker.id) - PASS;
        const inside = this.offset(blocker.id) + PASS;
        if (out >= LEFTMOST && this.clear(rider, out, -3, 9, except)) {
          lane.target = out;
          lane.passing = blocker.id;
        } else if (rider.kind === 'bot') {
          // No way by: closing in to the wheel, then at its speed
          this.caps.set(rider.id, follow(blocker.speed, blockerGap));
        } else if (
          inside <= RIGHTMOST &&
          this.clear(rider, inside, -3, 9, except)
        ) {
          lane.target = inside;
          lane.passing = blocker.id;
        }
      } else if (blocker && rider.kind === 'bot' && blockerGap < 2.4) {
        // Sitting in: not into the wheel ahead
        this.caps.set(rider.id, follow(blocker.speed, blockerGap));
      } else if (!lane.passing && lane.target !== rider.home) {
        if (this.clear(rider, rider.home, -2, 8, new Set()))
          lane.target = rider.home;
      }

      // The lane change: a critically damped spring, its sideways speed
      // held to what the forward speed allows (none standing still)
      const accel =
        STEER * STEER * (lane.target - lane.offset) - 2 * STEER * lane.drift;
      const most = Math.min(1.1, 0.1 * rider.speed + 0.05);
      lane.drift = Math.max(-most, Math.min(most, lane.drift + accel * dtS));
      lane.offset = Math.max(
        LEFTMOST,
        Math.min(RIGHTMOST, lane.offset + lane.drift * dtS),
      );
    }
  }
}
