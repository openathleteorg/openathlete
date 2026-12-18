/**
 * The training check: is a runner getting fitter? Heart rate at the same
 * output on flat ground, over the last six weeks against the six before,
 * shown as a course with its uncertainty, and left open rather than answered
 * on too little.
 *
 * Sources:
 * - Heart rate at a given submaximal output falls as endurance improves, and
 *   follows it from one's usual runs, without a test: Buchheit M (2014),
 *   Front Physiol 5:73, doi:10.3389/fphys.2014.00073; Vesterinen V et al.
 *   (2014), J Strength Cond Res 28(4):902-908,
 *   doi:10.1519/JSC.0000000000000349; Shushan T et al. (2023), Sports Med
 *   Open 9, doi:10.1186/s40798-023-00564-w.
 * - Buchheit (2014) reports that, for one athlete, authors have used 0.5 or
 *   1 times the athlete's own variation as the smallest worthwhile change.
 *   Here: half the spread between the athlete's runs. That choice is ours.
 * - A standardised run varies by 1.1 to 1.4 % from day to day at about 90 %
 *   of maximal heart rate: Lamberts RP et al. (2004), J Strength Cond Res
 *   18(3):641-645. Free runs vary far more (below), which is why the verdict
 *   is rare.
 * - Heart rate at the same work rises with the temperature: Arngrímsson SA
 *   et al. (2003), J Appl Physiol 94(3):1162-1168,
 *   doi:10.1152/japplphysiol.00508.2002. Two windows across a change of
 *   season differ for that reason too; the comparison does not correct it.
 *
 * What was measured (2026-11, two runners of one instance: 268 runs over
 * 108 weeks, mostly trail; 61 runs over 15 weeks, road and trail). The runs
 * of the two windows were dealt again at random at every weekly cut-off, so
 * that any verdict was false by construction:
 * - a threshold at four chances in five with four runs a window said BETTER
 *   or WORSE in 23 to 32 % of those cases;
 * - a permutation test at 5 % with six runs a window, the rule below, in
 *   about 4 % (3.8 to 4.6).
 * With it, the trail runner's smallest change that reads is about 9 beats a
 * minute, against changes of 2.7 in the middle, and half the cut-offs stay
 * open: too few runs with enough flat ground. The runner with more flat runs
 * is at about 4. Two athletes are not a population: the script
 * apps/api/scripts/training-check-false-alarms.mjs repeats the measure on
 * any instance and prints counts only.
 *
 * Heart rate is compared on flat stretches only: over whole outings it
 * varied by 12 beats a minute between a trail runner's runs at the same
 * output, by 7 on their flat stretches. The middle and the spread are the
 * median and the median deviation, which one outing with a failing heart
 * rate sensor does not move.
 */

/** Each window: the last six weeks, and the six before */
export const CHECK_WINDOW_DAYS = 42;
/** Runs a window needs before it is compared */
export const CHECK_MIN_RUNS = 6;
/** A change is worthwhile beyond this share of the spread between runs */
export const CHECK_NOISE_SHARE = 0.5;
/** Chance of a verdict when nothing changed, which the test holds */
export const CHECK_ALPHA = 0.05;

/** A band of output counts with these runs in each window */
const MIN_BAND_RUNS = 2;
/** Time a run needs in such bands: flat stretches are short on a trail */
const MIN_RUN_SECONDS = 5 * 60;
/**
 * Bands below this share of the athlete's brisk output (the 90th percentile
 * of the bands by time) are walking or standing: heart rate there follows
 * what came before, not the output
 */
const FLOOR_SHARE = 0.5;

export type CheckStatus = 'BETTER' | 'SAME' | 'WORSE' | 'OPEN';

export interface CheckComparison {
  status: CheckStatus;
  /** Median of the last window, null without a value */
  current: number | null;
  previous: number | null;
  /** current − previous, null while a window is empty */
  change: number | null;
  /**
   * What the change is uncertain by, about 19 times in 20: null with fewer
   * than two values in a window
   */
  margin: number | null;
  /** Spread between single values, each around the middle of its window */
  noise: number | null;
  /** Values in the last window, and in the one before */
  counts: [number, number];
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Scales a median absolute deviation to the standard deviation it estimates */
const DEVIATION_SCALE = 1.4826;
/** A median is less sure than a mean of as many values: its standard error */
const MEDIAN_ERROR = 1.2533;
/** Standard errors on each side of a value, 19 times in 20 */
const TWO_SIDED_95 = 1.96;

/** Every way to deal the values is tried up to this many, else a sample */
const EXACT_DEALS = 20_000;
const SAMPLED_DEALS = 5_000;

/** Ways to choose k of n, capped: only whether it is small matters */
function deals(n: number, k: number): number {
  let ways = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) {
    ways = (ways * (n - i + 1)) / i;
    if (ways > EXACT_DEALS) return Infinity;
  }
  return Math.round(ways);
}

/** Small seeded generator: the same runs always give the same answer */
function seeded(values: number[]): () => number {
  let state = values.length;
  for (const value of values) {
    state = (Math.imul(state ^ Math.round(value * 1000), 2654435761) + 1) | 0;
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How often dealing the values of both windows again, at random, sets them
 * as far apart as they are: the chance of the change when the windows do
 * not differ. Apart is read on ranks (the sum of the ranks of one window,
 * as Wilcoxon, Mann and Whitney do), so that one wild value weighs no more
 * than its place; the difference of the medians would not do, since most
 * deals of two separate groups leave the medians as far apart. Every deal
 * when there are few, a seeded sample otherwise.
 */
export function permutationChance(
  current: number[],
  previous: number[],
): number {
  const values = [...current, ...previous];
  const size = current.length;
  // Ranks from 1, ties sharing the mean of their places
  const order = values.map((_, index) => index);
  order.sort((a, b) => values[a] - values[b]);
  const pool = new Array<number>(values.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && values[order[j + 1]] === values[order[i]])
      j++;
    for (let k = i; k <= j; k++) pool[order[k]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  const expected = (size * (values.length + 1)) / 2;
  let sum = 0;
  for (let i = 0; i < size; i++) sum += pool[i];
  // A hair under the gap seen, so that rounding does not miss an equal deal
  const seen = Math.abs(sum - expected) - 1e-9;

  if (deals(pool.length, size) <= EXACT_DEALS) {
    let total = 0;
    let far = 0;
    const walk = (from: number, left: number, ranks: number) => {
      if (left === 0) {
        total++;
        if (Math.abs(ranks - expected) >= seen) far++;
        return;
      }
      for (let i = from; i <= pool.length - left; i++) {
        walk(i + 1, left - 1, ranks + pool[i]);
      }
    };
    walk(0, size, 0);
    return far / total;
  }

  const random = seeded(values);
  let far = 0;
  for (let deal = 0; deal < SAMPLED_DEALS; deal++) {
    let ranks = 0;
    // The first `size` places of a partial shuffle are a random deal
    for (let i = 0; i < size; i++) {
      const j = i + Math.floor(random() * (pool.length - i));
      [pool[i], pool[j]] = [pool[j], pool[i]];
      ranks += pool[i];
    }
    if (Math.abs(ranks - expected) >= seen) far++;
  }
  // The deal seen counts as one of them: never a chance of zero
  return (far + 1) / (SAMPLED_DEALS + 1);
}

/**
 * Compares the values of two windows. Open with too few of them. A verdict
 * needs a change that is worthwhile (beyond half the spread between single
 * values) and that a random deal of the same values reaches less than once
 * in twenty; anything else reads as the same.
 */
export function compareWindows(
  current: number[],
  previous: number[],
  {
    higherIsBetter,
    minCount = CHECK_MIN_RUNS,
  }: { higherIsBetter: boolean; minCount?: number },
): CheckComparison {
  const now = current.length ? median(current) : null;
  const before = previous.length ? median(previous) : null;
  const counts: [number, number] = [current.length, previous.length];
  const change = now !== null && before !== null ? now - before : null;
  // Each value against the middle of its own window: a real change between
  // the windows is not spread
  const noise =
    now !== null && before !== null && current.length + previous.length > 2
      ? DEVIATION_SCALE *
        median([
          ...current.map((value) => Math.abs(value - now)),
          ...previous.map((value) => Math.abs(value - before)),
        ])
      : null;
  const margin =
    noise !== null && current.length > 1 && previous.length > 1
      ? TWO_SIDED_95 *
        MEDIAN_ERROR *
        noise *
        Math.sqrt(1 / current.length + 1 / previous.length)
      : null;
  const base = {
    current: now,
    previous: before,
    change,
    margin,
    noise,
    counts,
  };
  if (
    change === null ||
    noise === null ||
    current.length < minCount ||
    previous.length < minCount
  ) {
    return { status: 'OPEN', ...base };
  }
  const moved =
    change !== 0 &&
    Math.abs(change) > CHECK_NOISE_SHARE * noise &&
    permutationChance(current, previous) < CHECK_ALPHA;
  const status: CheckStatus = !moved
    ? 'SAME'
    : change > 0 === higherIsBetter
      ? 'BETTER'
      : 'WORSE';
  return { status, ...base };
}

export interface CardiacBand {
  activityId: number;
  /** In the last window, or the one before */
  current: boolean;
  /** Band of output: a slice of speed or of power */
  band: number;
  seconds: number;
  /** Mean heart rate of the run in the band */
  heartrate: number;
}

/** The band below which 90 % of the time was spent; bands start at zero */
function briskBand(bands: CardiacBand[]): number {
  const seconds = new Map<number, number>();
  let total = 0;
  for (const row of bands) {
    seconds.set(row.band, (seconds.get(row.band) ?? 0) + row.seconds);
    total += row.seconds;
  }
  let passed = 0;
  for (const [band, time] of [...seconds].sort(([a], [b]) => a - b)) {
    passed += time;
    if (passed >= total * 0.9) return band;
  }
  return 0;
}

export interface CardiacRun {
  activityId: number;
  current: boolean;
  /** Beats a minute against the usual at the same output */
  score: number;
}

/**
 * Heart rate of each run against the athlete's usual one at the same output
 * on flat ground, in beats a minute: negative when the heart beat slower
 * than usual. Bands are compared one by one, since heart rate rises with
 * output and an easy week would otherwise read as fitness. Only bands run in
 * both windows count, above walking pace, and runs with enough time in them.
 */
export function cardiacScores(bands: CardiacBand[]): {
  runs: CardiacRun[];
  /** The band with the most time, to name the output the answer is about */
  referenceBand: number | null;
} {
  const floor = briskBand(bands) * FLOOR_SHARE;
  const byBand = new Map<number, CardiacBand[]>();
  for (const row of bands) {
    if (row.band < floor) continue;
    byBand.set(row.band, [...(byBand.get(row.band) ?? []), row]);
  }
  const usual = new Map<number, number>();
  let referenceBand: number | null = null;
  let most = 0;
  for (const [band, rows] of byBand) {
    const now = rows.filter((row) => row.current).length;
    if (now < MIN_BAND_RUNS || rows.length - now < MIN_BAND_RUNS) continue;
    usual.set(band, median(rows.map((row) => row.heartrate)));
    const seconds = rows.reduce((sum, row) => sum + row.seconds, 0);
    if (seconds > most) {
      most = seconds;
      referenceBand = band;
    }
  }

  const totals = new Map<
    number,
    { current: boolean; seconds: number; beats: number }
  >();
  for (const row of bands) {
    const reference = usual.get(row.band);
    if (reference === undefined) continue;
    const run = totals.get(row.activityId) ?? {
      current: row.current,
      seconds: 0,
      beats: 0,
    };
    run.seconds += row.seconds;
    run.beats += (row.heartrate - reference) * row.seconds;
    totals.set(row.activityId, run);
  }
  const runs: CardiacRun[] = [];
  for (const [activityId, run] of totals) {
    if (run.seconds < MIN_RUN_SECONDS) continue;
    runs.push({
      activityId,
      current: run.current,
      score: run.beats / run.seconds,
    });
  }
  return { runs, referenceBand };
}
