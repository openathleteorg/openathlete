export interface ActivityStream {
  time?: number[];
  distance?: number[];
  /** Recorded speed in m/s, with null for unavailable samples. */
  speed?: (number | null)[];
  /** 1 if the interval until the next sample overlaps a timer pause, else 0. */
  timerPaused?: number[];
  /** One entry per time sample; [] means GPS unavailable (never [0, 0]). */
  latlng?: number[][];
  /** m, with null where none was recorded: not sea level */
  altitude?: (number | null)[];
  /** bpm, with null where the sensor dropped out; some sources write 0 */
  heartrate?: (number | null)[];
  /** rpm, with null where the sensor dropped out */
  cadence?: (number | null)[];
  /** W, with null where the power meter dropped out: not a 0 W sample */
  watts?: (number | null)[];
  temp?: number[];
  gap?: number[]; // grade-adjusted speed (m/s)
  norm?: number[]; // normalized speed (m/s) accounting for slope, weather, altitude, etc.
  /** Vertical oscillation in mm, with null where none was recorded */
  verticalOscillation?: (number | null)[];
  /** Step length in mm, with null where none was recorded */
  stepLength?: (number | null)[];
  /** Vertical ratio in %, with null where none was recorded */
  verticalRatio?: (number | null)[];
  /** Respiration rate in breaths per minute, with null where none was recorded */
  respiration?: (number | null)[];
  /** Ground contact time in ms; null where the watch recorded none (walking) */
  stanceTime?: (number | null)[];
  /** Right leg's share of the power in %; null where the pedals recorded none (coasting) */
  leftRightBalance?: (number | null)[];
  /** DFA alpha-1 (aerobic stability) per record, computed natively from the Garmin HRV RR intervals. Null where not computable. */
  dfaAlpha1?: (number | null)[];
  /** W'bal (J), computed on the fly from `watts` + the athlete's CP/W'. Never stored. */
  wbal?: number[];
  /** Torque (Nm), computed on the fly from `watts` and `cadence`. Null without either, or at cadence 0. Never stored. */
  torque?: (number | null)[];
}

export type CompressedActivityStreamUnit =
  | { r: number; v: number | number[] | null } // repeat
  | { s: number; i: number } // increment
  | (number | number[] | null);

export interface CompressedActivityStream {
  time?: CompressedActivityStreamUnit[];
  distance?: CompressedActivityStreamUnit[];
  speed?: CompressedActivityStreamUnit[];
  timerPaused?: CompressedActivityStreamUnit[];
  latlng?: CompressedActivityStreamUnit[];
  altitude?: CompressedActivityStreamUnit[];
  heartrate?: CompressedActivityStreamUnit[];
  cadence?: CompressedActivityStreamUnit[];
  watts?: CompressedActivityStreamUnit[];
  temp?: CompressedActivityStreamUnit[];
  gap?: CompressedActivityStreamUnit[]; // grade-adjusted speed (m/s)
  norm?: CompressedActivityStreamUnit[]; // normalized speed (m/s) accounting for slope, weather, altitude, etc.
  verticalOscillation?: CompressedActivityStreamUnit[];
  stepLength?: CompressedActivityStreamUnit[];
  verticalRatio?: CompressedActivityStreamUnit[];
  respiration?: CompressedActivityStreamUnit[];
  stanceTime?: CompressedActivityStreamUnit[];
  leftRightBalance?: CompressedActivityStreamUnit[];
  dfaAlpha1?: CompressedActivityStreamUnit[];
}
