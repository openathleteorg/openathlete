/**
 * Moving riders over the network with as few messages as can be: dead
 * reckoning. Everyone carries the others on at their last known speed;
 * a rider sends a state only when the others' guess of where they are
 * would be off by more than a metre (a change of pace, a climb), and at
 * least every few seconds. Riding steadily, that is one message in three
 * seconds; the server batches them into a snapshot a tick.
 *
 * On the receiving side a new state seldom matches where the rider was
 * drawn: the difference is eased away over a second, never by moving
 * backwards, so riders glide rather than jump.
 */

/** The others' guess may drift this far before a state is sent, m */
export const DRIFT_M = 1;
/** A change of speed sent at once, before the guess drifts, m/s */
export const SURGE_MS = 1.5;
/** A state at least this often, ms: riders who stopped are seen to stop */
export const HEARTBEAT_MS = 3000;
/** And never more often than this, ms */
export const SOONEST_MS = 250;
/** Past this the rider is placed at once rather than eased, m */
const SNAP_M = 40;
/** How long a correction takes to ease away, s */
const EASE_S = 0.9;

/** What the sender last told the others */
export class Reckoner {
  private sent: { distance: number; speed: number; at: number } | null = null;

  /** Whether to send this state now */
  due(distance: number, speed: number, now: number): boolean {
    const sent = this.sent;
    if (!sent) return true;
    const since = now - sent.at;
    if (since < SOONEST_MS) return false;
    if (since >= HEARTBEAT_MS) return true;
    const guess = sent.distance + (sent.speed * since) / 1000;
    // Off by a metre, or about to be: an attack, a stop
    return (
      Math.abs(guess - distance) > DRIFT_M ||
      Math.abs(speed - sent.speed) > SURGE_MS
    );
  }

  sentAt(distance: number, speed: number, now: number) {
    this.sent = { distance, speed, at: now };
  }

  reset() {
    this.sent = null;
  }
}

/** Another rider as drawn: their last state carried on, corrections eased */
export class RemoteTrack {
  private base = { distance: 0, speed: 0, at: 0 };
  /** Where they are drawn minus where the state says, m */
  private error = 0;
  private known = false;
  power = 0;
  cadence = 0;

  /**
   * A state, `age` ms old when the server sent it, received at `now`
   * (ms, the receiver's clock)
   */
  receive(
    distance: number,
    speed: number,
    power: number,
    cadence: number,
    age: number,
    now: number,
  ) {
    const drawn = this.known ? this.distance(now) : null;
    this.base = { distance, speed, at: now - age };
    this.power = power;
    this.cadence = cadence;
    const guess = this.guess(now);
    this.error =
      drawn === null || Math.abs(drawn - guess) > SNAP_M ? 0 : drawn - guess;
    this.known = true;
  }

  private guess(now: number) {
    return (
      this.base.distance +
      (this.base.speed * Math.max(0, now - this.base.at)) / 1000
    );
  }

  /** Eases the correction for `dtS`: the drawn speed stays forwards */
  step(dtS: number) {
    if (this.error === 0 || dtS <= 0) return;
    const speed = this.base.speed;
    // The correction's own speed, bounded so the rider never stops dead
    // nor races: at most 60 % of their speed back, 1 m/s and more forwards
    const rate = Math.max(
      -0.6 * speed - 0.2,
      Math.min(0.6 * speed + 1, -this.error / EASE_S),
    );
    const next = this.error + rate * dtS;
    this.error = Math.sign(next) !== Math.sign(this.error) ? 0 : next;
  }

  /** Where the rider is drawn now, m along the route */
  distance(now: number) {
    return this.guess(now) + this.error;
  }

  get speed() {
    return this.base.speed;
  }
}
