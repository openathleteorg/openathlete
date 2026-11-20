import { sparksPerMinute } from '@openathlete/shared';

/** Without an FTP, Sparks count against this, W (the hub says so) */
export const FALLBACK_FTP_W = 200;

/**
 * The Sparks a ride earns, as it goes: 10 a minute at the rider's FTP, in
 * proportion to the power (see the shared rates), counted to the fraction
 * and sent to the server in whole Sparks now and then. Pure: fed time and
 * power, so tested with chosen numbers.
 */
export class SparksMeter {
  /** Earned this ride, to the fraction */
  private earned = 0;
  /** Whole Sparks already handed out to be sent */
  private sent = 0;

  /** A step of riding: `dtS` at `powerW` */
  add(dtS: number, powerW: number, ftpW: number | null) {
    this.earned +=
      (sparksPerMinute(powerW, ftpW ?? FALLBACK_FTP_W) * Math.max(0, dtS)) / 60;
  }

  /** Earned this ride, whole */
  get total() {
    // A hair over, so sums of sixths land on their whole
    return Math.floor(this.earned + 1e-6);
  }

  /** Earned and not yet handed out to be sent */
  get unsent() {
    return this.total - this.sent;
  }

  /** Sparks a minute at this power now */
  rate(powerW: number, ftpW: number | null) {
    return sparksPerMinute(powerW, ftpW ?? FALLBACK_FTP_W);
  }

  /** The whole Sparks not yet sent: taken, to be sent */
  take(): number {
    const due = this.total - this.sent;
    this.sent += due;
    return due;
  }

  /** A send failed: they go with the next one */
  giveBack(sparks: number) {
    this.sent -= sparks;
  }
}
