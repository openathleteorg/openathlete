/** Slower than this is felt, ms a frame: 45 a second */
const SLOW_MS = 22;
/** As fast as a screen shows: 60 a second, or 50 */
const FAST_MS = 20.5;
/** A longer gap is a sleeping tab or a stall, not the picture's cost */
const GAP_MS = 250;
/** Judged over this long at a time */
const WINDOW_MS = 1500;
/** Smooth for this long before a sharper picture is tried again */
const RETRY_MS = 20_000;

/**
 * Keeps the ride smooth on whatever draws it. From the time between frames
 * it says how much to relieve the picture: 0 as asked for, then one step
 * after another while it stays slow. Once smooth for a good while a step is
 * taken back; if that was too much, the next try comes twice as late.
 *
 * Where the last step changes nothing, the picture is not what is slow (a
 * browser saving its battery draws 30 frames a second whatever it is
 * asked): everything is given back, for good.
 */
export class Smoothness {
  level = 0;
  /** Still slow with all the relief there is */
  struggling = false;
  private last: number | null = null;
  private spent = 0;
  private frames = 0;
  private slow = 0;
  private smooth = 0;
  private retry = RETRY_MS;
  private raised = false;
  private before = 0;
  private done = false;

  constructor(private readonly most: number) {}

  /** A frame was drawn at `nowMs`; true when the level has changed */
  tick(nowMs: number): boolean {
    const dt = this.last === null ? 0 : nowMs - this.last;
    this.last = nowMs;
    if (this.done || dt <= 0) return false;
    if (dt > GAP_MS) {
      this.spent = this.frames = 0;
      return false;
    }
    this.spent += dt;
    this.frames += 1;
    if (this.spent < WINDOW_MS) return false;
    const mean = this.spent / this.frames;
    this.spent = this.frames = 0;
    return this.judge(mean);
  }

  private judge(mean: number): boolean {
    const { level } = this;
    this.slow = mean > SLOW_MS ? this.slow + 1 : 0;
    this.smooth = mean < FAST_MS ? this.smooth + WINDOW_MS : 0;
    if (this.slow >= 2) {
      this.slow = 0;
      if (this.raised) this.retry *= 2;
      this.raised = false;
      if (level === 0) this.before = mean;
      if (level < this.most) this.level = level + 1;
      else if (mean > this.before * 0.9) {
        this.level = 0;
        this.done = true;
      } else this.struggling = true;
    } else if (level > 0 && this.smooth >= this.retry) {
      this.smooth = 0;
      this.raised = true;
      this.level = level - 1;
    }
    return this.level !== level;
  }
}
