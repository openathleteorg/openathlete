/**
 * Running figures for the HUD and the moments, fed every frame with the
 * frame's duration: they weigh each sample by the time it lasted, so a slow
 * or a fast screen gives the same numbers.
 */

/** The mean of a value over the last `windowS` seconds: "3 s power" */
export class RollingAverage {
  private samples: { dtS: number; value: number }[] = [];
  private totalS = 0;
  private sum = 0;

  constructor(private readonly windowS: number) {}

  push(dtS: number, value: number) {
    if (dtS <= 0) return;
    this.samples.push({ dtS, value });
    this.totalS += dtS;
    this.sum += dtS * value;
    // Drop what fell out of the window, the oldest cut to fit
    while (this.totalS - this.samples[0].dtS >= this.windowS) {
      const old = this.samples.shift()!;
      this.totalS -= old.dtS;
      this.sum -= old.dtS * old.value;
    }
  }

  get value(): number | null {
    return this.totalS > 0 ? Math.round(this.sum / this.totalS) : null;
  }

  reset() {
    this.samples = [];
    this.totalS = 0;
    this.sum = 0;
  }
}

/** Time held on target and mean power, over an interval or the session */
export class TargetTally {
  /** s with a power target */
  targetS = 0;
  /** s of those within the target band */
  inBandS = 0;
  private powerSum = 0;
  private powerS = 0;

  /**
   * `value` is what the band is checked against: the power by default, the
   * heart rate or the cadence for a step that targets them
   */
  add(
    dtS: number,
    powerW: number | null,
    band: [number, number] | null,
    value: number | null = powerW,
  ) {
    if (dtS <= 0) return;
    if (powerW !== null) {
      this.powerSum += powerW * dtS;
      this.powerS += dtS;
    }
    if (!band) return;
    this.targetS += dtS;
    if (value !== null && value >= band[0] && value <= band[1])
      this.inBandS += dtS;
  }

  /** Share of the targeted time on target, 0 to 1; null without a target */
  get inBandShare(): number | null {
    return this.targetS > 0 ? this.inBandS / this.targetS : null;
  }

  get meanPowerW(): number | null {
    return this.powerS > 0 ? Math.round(this.powerSum / this.powerS) : null;
  }
}
