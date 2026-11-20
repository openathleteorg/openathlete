/**
 * What the ride writes down: one sample per second of riding, as head units
 * record (FIT "1 s recording"), plus laps and pauses. The FIT file and the
 * summary are built from it.
 */
export interface RideSample {
  /** Wall-clock time of the sample, ms since the epoch */
  at: number;
  powerW: number;
  cadenceRpm: number | null;
  heartRateBpm: number | null;
  speedMs: number;
  distanceM: number;
  altitudeM: number;
  /** Where on the Earth the island puts the rider (see island/geo.ts) */
  position: { latitude: number; longitude: number } | null;
}

export interface RideLap {
  /** Index of the lap's first sample */
  startIndex: number;
  name: string | null;
}

export interface RidePause {
  /** ms since the epoch */
  from: number;
  to: number;
}

export interface RideRecord {
  startedAt: number;
  endedAt: number;
  samples: RideSample[];
  laps: RideLap[];
  pauses: RidePause[];
}

export interface SampleInput {
  powerW: number | null;
  cadenceRpm: number | null;
  heartRateBpm: number | null;
  speedMs: number;
  distanceM: number;
  altitudeM: number;
  position?: { latitude: number; longitude: number } | null;
}

export class RideRecorder {
  private readonly samples: RideSample[] = [];
  private readonly laps: RideLap[] = [{ startIndex: 0, name: null }];
  private readonly pauses: RidePause[] = [];
  private startedAt: number | null = null;
  private pausedAt: number | null = null;
  private recordedS = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * Called every frame with the seconds ridden so far (pauses left out):
   * writes one sample for each whole second crossed.
   */
  update(ridingS: number, input: SampleInput) {
    if (this.startedAt === null) this.startedAt = this.now();
    while (this.recordedS + 1 <= ridingS) {
      this.recordedS += 1;
      this.samples.push({
        at: this.now(),
        powerW: Math.max(0, Math.round(input.powerW ?? 0)),
        cadenceRpm:
          input.cadenceRpm === null ? null : Math.round(input.cadenceRpm),
        heartRateBpm:
          input.heartRateBpm === null ? null : Math.round(input.heartRateBpm),
        speedMs: input.speedMs,
        distanceM: input.distanceM,
        altitudeM: input.altitudeM,
        position: input.position ?? null,
      });
    }
  }

  pause() {
    if (this.pausedAt === null && this.startedAt !== null)
      this.pausedAt = this.now();
  }

  resume() {
    if (this.pausedAt === null) return;
    this.pauses.push({ from: this.pausedAt, to: this.now() });
    this.pausedAt = null;
  }

  /** A new lap from the next sample on: a session's next interval */
  lap(name: string | null) {
    const startIndex = this.samples.length;
    const last = this.laps[this.laps.length - 1];
    if (last.startIndex === startIndex) last.name = name;
    else this.laps.push({ startIndex, name });
  }

  get sampleCount() {
    return this.samples.length;
  }

  finish(): RideRecord {
    this.resume();
    const startedAt = this.startedAt ?? this.now();
    return {
      startedAt,
      endedAt: this.samples[this.samples.length - 1]?.at ?? startedAt,
      samples: [...this.samples],
      // A lap that would hold no sample is dropped
      laps: this.laps.filter((lap) => lap.startIndex < this.samples.length),
      pauses: [...this.pauses],
    };
  }
}
