import type { RevolutionSample } from './parsers/cycling-power';

/**
 * Turns cumulative revolution counters into a rate. Counters and event times
 * wrap around (a uint16 crank counter, 64 s of 1/1024 s ticks), and a sensor
 * repeats its last event while nothing turns, so a rate needs two samples
 * with a new event between them.
 */
export class RevolutionRate {
  private last: RevolutionSample | null = null;
  private lastEventAt = 0;
  private rate = 0;

  constructor(
    /** Where the revolution counter wraps (2^16 for cranks, 2^32 for wheels) */
    private readonly revolutionModulo: number,
    /** Where the event time wraps, in seconds (65536 ticks) */
    private readonly timeModuloS: number,
    /** Seconds without a new event before the rate falls to zero */
    private readonly staleAfterS = 3,
  ) {}

  /** Revolutions per second after this sample; `nowS` is a local clock */
  push(sample: RevolutionSample, nowS: number): number {
    const previous = this.last;
    this.last = sample;
    if (!previous) {
      this.lastEventAt = nowS;
      return this.rate;
    }
    const revolutions =
      (sample.revolutions - previous.revolutions + this.revolutionModulo) %
      this.revolutionModulo;
    const seconds =
      (sample.eventTimeS - previous.eventTimeS + this.timeModuloS) %
      this.timeModuloS;
    if (revolutions > 0 && seconds > 0) {
      this.rate = revolutions / seconds;
      this.lastEventAt = nowS;
    } else if (nowS - this.lastEventAt > this.staleAfterS) {
      this.rate = 0;
    }
    return this.rate;
  }

  /** The rate now, zero once the sensor has stopped seeing revolutions */
  current(nowS: number): number {
    return nowS - this.lastEventAt > this.staleAfterS ? 0 : this.rate;
  }
}

export const crankRate = () => new RevolutionRate(2 ** 16, 64);
/** Wheel times wrap at 32 s in Cycling Power (1/2048 s), 64 s in CSC */
export const wheelRate = (timeModuloS: 32 | 64) =>
  new RevolutionRate(2 ** 32, timeModuloS);
