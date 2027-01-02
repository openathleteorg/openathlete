#!/usr/bin/env node
// How often does the training check say BETTER or WORSE when nothing changed?
//
// Replays the "fitter" comparison (libs/shared/src/utils/training-check.ts)
// over the running history of every athlete of an instance, at every weekly
// cut-off, then deals the runs of the two windows again at random: any
// verdict on a random deal is a false alarm by construction.
//
// It only reads, in a read-only session, and prints sums over athletes:
// no id, no date, no line about one athlete. A group of fewer than five
// athletes is not printed on its own.
//
// What it compares:
//   - the rule first proposed (four chances in five, four runs a window)
//     with the rule of the pull request (ranks, 5 %, six runs a window);
//   - runners mostly on the road with runners mostly on trails;
//   - running power with speed as the output.
//
// It works from the recorded streams, not from activity_profile_bin, so that
// it runs before the migration of the pull request: flat stretches and bands
// are computed here as activity-profile.ts does. Without a stored
// grade-adjusted speed it takes the recorded speed, which is the same thing
// on flat ground.
//
// Run it where the API runs, with its DATABASE_URL:
//   cd apps/api && node scripts/training-check-false-alarms.mjs
// or, in a container that does not hold the file:
//   docker exec -i <api> sh -c 'cd /app/apps/api && node --input-type=module -' \
//     < apps/api/scripts/training-check-false-alarms.mjs
//
// Options: --days=730 (history read), --min-runs=40 (runs an athlete needs),
// --max-athletes=0 (0: all), --shuffles=100 (random deals per cut-off).
import { pathToFileURL } from 'node:url';

const DAY = 86_400_000;
const WINDOW_DAYS = 42;
const SMALL_GROUP = 5;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};
const quartiles = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return [at(0.25), at(0.5), at(0.75)].map((v) => Math.round(v * 10) / 10);
};

const CHANNELS = ['time', 'distance', 'altitude', 'heartrate', 'watts', 'gap'];

/**
 * A channel as recorded. Streams are stored compressed: `{ r, v }` is a value
 * repeated r times, `{ s, i }` counts i values up from s. Same reading as
 * uncompressStream in src/modules/core/helpers/activity-stream.ts, copied so
 * that the script stays one file; a spec checks the two against each other.
 */
function uncompress(channel) {
  const values = [];
  for (const unit of channel) {
    if (unit === null || typeof unit !== 'object' || Array.isArray(unit)) {
      values.push(unit);
    } else if ('r' in unit && 'v' in unit) {
      for (let i = 0; i < unit.r; i++) values.push(unit.v);
    } else if ('s' in unit && 'i' in unit) {
      for (let i = 0; i < unit.i; i++) values.push(unit.s + i);
    }
  }
  return values;
}

/** The channels the check reads, out of a stream as the database holds it */
export function readStream(stored) {
  const stream = {};
  for (const key of CHANNELS) {
    const channel = stored?.[key];
    if (Array.isArray(channel) && channel.length) {
      stream[key] = uncompress(channel);
    }
  }
  return stream;
}

/** A generator with a seed: two runs of the script print the same counts */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- One run: heart rate by band of output on its flat stretches ----------

/** A missing altitude (null) stays missing, and weighs nothing around it */
function smoothAltitude(altitude, distance) {
  const half = 50;
  const result = [];
  let low = 0;
  let high = 0;
  let sum = 0;
  let known = 0;
  for (let i = 0; i < altitude.length; i++) {
    while (high < altitude.length && distance[high] <= distance[i] + half) {
      sum += altitude[high] ?? 0;
      if (altitude[high] !== null) known++;
      high++;
    }
    while (distance[low] < distance[i] - half) {
      sum -= altitude[low] ?? 0;
      if (altitude[low] !== null) known--;
      low++;
    }
    result.push(altitude[i] === null ? null : sum / known);
  }
  return result;
}

/**
 * Which samples lie on stretches of 50 m within 4 % of flat; without an
 * altitude at both ends, the slope is unknown and the stretch does not count
 */
function flatStretches(time, distance, altitude) {
  const count = Math.min(time.length, distance.length, altitude.length);
  const smooth = smoothAltitude(
    altitude.slice(0, count),
    distance.slice(0, count),
  );
  const flat = new Array(time.length).fill(false);
  let start = 0;
  for (let i = 1; i < count; i++) {
    const metres = distance[i] - distance[start];
    if (metres < 50 && i < count - 1) continue;
    const unknown = smooth[i] === null || smooth[start] === null;
    const grade = metres > 0 ? (smooth[i] - smooth[start]) / metres : 0;
    if (!unknown && Math.abs(grade) <= 0.04) flat.fill(true, start, i);
    start = i;
  }
  return flat;
}

/** [band, seconds, mean heart rate] after the first five minutes */
function bands(time, heartrate, output, band, flat) {
  const bins = new Map();
  const count = Math.min(time.length, heartrate.length, output.length);
  for (let i = 0; i < count - 1; i++) {
    const seconds = time[i + 1] - time[i];
    if (!(seconds > 0) || seconds > 5) continue;
    if (!(heartrate[i] > 0) || !(output[i] > 0) || !flat[i]) continue;
    if (time[i] - time[0] < 300) continue;
    const key = band(output[i]);
    const bin = bins.get(key) ?? [0, 0];
    bin[0] += seconds;
    bin[1] += heartrate[i] * seconds;
    bins.set(key, bin);
  }
  return [...bins]
    .filter(([, [seconds]]) => seconds >= 60)
    .map(([key, [seconds, beats]]) => [key, seconds, beats / seconds]);
}

/** The bands of a run on power and on speed, or null without a usable stream */
export function profile(stream) {
  const { time, distance, altitude, heartrate, watts, gap } = stream ?? {};
  if (!time || !distance || !altitude || !heartrate || time.length < 600) {
    return null;
  }
  const flat = flatStretches(time, distance, altitude);
  // Speed over the 5 s before, when no grade-adjusted speed was stored
  const speed =
    gap ??
    time.map((t, i) => {
      const from = Math.max(0, i - 5);
      return t > time[from]
        ? (distance[i] - distance[from]) / (t - time[from])
        : 0;
    });
  return {
    power:
      watts && watts.some((value) => value > 0)
        ? bands(time, heartrate, watts, (value) => Math.floor(value / 10), flat)
        : null,
    speed: bands(
      time,
      heartrate,
      speed,
      (value) => Math.floor(value * 3.6 * 2),
      flat,
    ),
  };
}

// --- The comparison, as in training-check.ts ------------------------------

/** Each run against the usual heart rate of its bands: rows {id, current, band, seconds, heartrate} */
function scores(rows) {
  const seconds = new Map();
  let total = 0;
  for (const row of rows) {
    seconds.set(row.band, (seconds.get(row.band) ?? 0) + row.seconds);
    total += row.seconds;
  }
  let passed = 0;
  let brisk = 0;
  for (const [band, time] of [...seconds].sort(([a], [b]) => a - b)) {
    passed += time;
    if (passed >= total * 0.9) {
      brisk = band;
      break;
    }
  }
  const byBand = new Map();
  for (const row of rows) {
    if (row.band < brisk * 0.5) continue;
    byBand.set(row.band, [...(byBand.get(row.band) ?? []), row]);
  }
  const usual = new Map();
  for (const [band, list] of byBand) {
    const now = list.filter((row) => row.current).length;
    if (now < 2 || list.length - now < 2) continue;
    usual.set(band, median(list.map((row) => row.heartrate)));
  }
  const runs = new Map();
  for (const row of rows) {
    const reference = usual.get(row.band);
    if (reference === undefined) continue;
    const run = runs.get(row.id) ?? {
      current: row.current,
      seconds: 0,
      beats: 0,
    };
    run.seconds += row.seconds;
    run.beats += (row.heartrate - reference) * row.seconds;
    runs.set(row.id, run);
  }
  const result = { current: [], previous: [] };
  for (const run of runs.values()) {
    if (run.seconds < 300) continue;
    result[run.current ? 'current' : 'previous'].push(run.beats / run.seconds);
  }
  return result;
}

const spread = (a, b) => {
  const middleA = median(a);
  const middleB = median(b);
  return (
    1.4826 *
    median([
      ...a.map((value) => Math.abs(value - middleA)),
      ...b.map((value) => Math.abs(value - middleB)),
    ])
  );
};

/** Chance that a random deal sets the rank sums as far apart (sampled) */
function rankChance(a, b, random, deals) {
  const values = [...a, ...b];
  const order = values
    .map((_, index) => index)
    .sort((x, y) => values[x] - values[y]);
  const ranks = new Array(values.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && values[order[j + 1]] === values[order[i]])
      j++;
    for (let k = i; k <= j; k++) ranks[order[k]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  const expected = (a.length * (values.length + 1)) / 2;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += ranks[i];
  const seen = Math.abs(sum - expected) - 1e-9;
  let far = 0;
  for (let deal = 0; deal < deals; deal++) {
    let dealt = 0;
    for (let i = 0; i < a.length; i++) {
      const j = i + Math.floor(random() * (ranks.length - i));
      [ranks[i], ranks[j]] = [ranks[j], ranks[i]];
      dealt += ranks[i];
    }
    if (Math.abs(dealt - expected) >= seen) far++;
  }
  return (far + 1) / (deals + 1);
}

/** null: open; 0: the same; 1: lower heart rate; -1: higher */
export const RULES = {
  'first proposal (4 in 5, 4 runs)': (a, b) => {
    if (a.length < 4 || b.length < 4) return null;
    const change = median(a) - median(b);
    const limit =
      spread(a, b) *
      Math.max(0.5, 1.2816 * 1.2533 * Math.sqrt(1 / a.length + 1 / b.length));
    return change === 0 || Math.abs(change) <= limit ? 0 : change < 0 ? 1 : -1;
  },
  'pull request (ranks at 5 %, 6 runs)': (a, b, random, deals) => {
    if (a.length < 6 || b.length < 6) return null;
    const change = median(a) - median(b);
    if (change === 0 || Math.abs(change) <= 0.5 * spread(a, b)) return 0;
    return rankChance(a, b, random, deals) < 0.05 ? (change < 0 ? 1 : -1) : 0;
  },
};

const emptyCounts = () => ({
  cutoffs: 0,
  open: 0,
  better: 0,
  same: 0,
  worse: 0,
  dealt: 0,
  falseAlarms: 0,
});

/**
 * One athlete: runs [{at (ms), bands [[band, seconds, heartrate]]}], oldest
 * first. Returns counts per rule and three figures about the data.
 */
export function replay(runs, random, shuffles) {
  const counts = Object.fromEntries(
    Object.keys(RULES).map((rule) => [rule, emptyCounts()]),
  );
  const perWindow = [];
  const spreads = [];
  const detectable = [];
  const first = runs[0].at;
  const last = runs[runs.length - 1].at;
  for (
    let cut = first + 2 * WINDOW_DAYS * DAY;
    cut <= last + DAY;
    cut += 7 * DAY
  ) {
    const rows = [];
    runs.forEach((run, id) => {
      if (run.at <= cut - 2 * WINDOW_DAYS * DAY || run.at > cut) return;
      const current = run.at > cut - WINDOW_DAYS * DAY;
      for (const [band, seconds, heartrate] of run.bands) {
        rows.push({ id, current, band, seconds, heartrate });
      }
    });
    const { current, previous } = scores(rows);
    perWindow.push((current.length + previous.length) / 2);
    if (current.length >= 6 && previous.length >= 6) {
      const noise = spread(current, previous);
      spreads.push(noise);
      detectable.push(
        1.96 *
          1.2533 *
          noise *
          Math.sqrt(1 / current.length + 1 / previous.length),
      );
    }
    for (const [name, rule] of Object.entries(RULES)) {
      const count = counts[name];
      count.cutoffs++;
      const verdict = rule(current, previous, random, 400);
      if (verdict === null) {
        count.open++;
        continue;
      }
      count[verdict === 0 ? 'same' : verdict > 0 ? 'better' : 'worse']++;
      // The same runs dealt again at random: nothing changed, by construction
      const pool = [...current, ...previous];
      for (let deal = 0; deal < shuffles; deal++) {
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        const dealt = rule(
          pool.slice(0, current.length),
          pool.slice(current.length),
          random,
          150,
        );
        if (dealt === null) continue;
        count.dealt++;
        if (dealt !== 0) count.falseAlarms++;
      }
    }
  }
  return {
    counts,
    runsPerWindow: perWindow.length ? median(perWindow) : null,
    spread: spreads.length ? median(spreads) : null,
    detectable: detectable.length ? median(detectable) : null,
  };
}

// --- All athletes ----------------------------------------------------------

const RUNNING = ['RUNNING', 'TRAIL_RUNNING'];

/**
 * `query(sql, ...params)` returns rows. Reads athlete by athlete and run by
 * run, so that one stream is in memory at a time.
 */
export async function measure(query, options = {}) {
  const days = options.days ?? 730;
  const minRuns = options.minRuns ?? 40;
  const maxAthletes = options.maxAthletes ?? 0;
  const shuffles = options.shuffles ?? 100;
  const since = new Date(Date.now() - days * DAY);
  const random = seeded(20261202);

  const athletes = await query(
    `SELECT e.athlete_id AS athlete,
       count(*)::int AS runs,
       count(*) FILTER (WHERE a.sport::text = 'TRAIL_RUNNING')::int AS trail
     FROM event e
     JOIN event_activity a ON a.event_id = e.event_id
     WHERE e.type::text = 'ACTIVITY' AND e.start_date >= $1
       AND a.sport::text = ANY($2) AND a.stream IS NOT NULL
     GROUP BY e.athlete_id
     HAVING count(*) >= $3
     ORDER BY e.athlete_id`,
    since,
    RUNNING,
    minRuns,
  );
  const chosen = maxAthletes > 0 ? athletes.slice(0, maxAthletes) : athletes;

  const groups = new Map();
  const group = (name) => {
    if (!groups.has(name)) {
      groups.set(name, {
        athletes: 0,
        runs: 0,
        counts: Object.fromEntries(
          Object.keys(RULES).map((rule) => [rule, emptyCounts()]),
        ),
        runsPerWindow: [],
        spread: [],
        detectable: [],
      });
    }
    return groups.get(name);
  };
  let withoutStream = 0;

  for (const athlete of chosen) {
    const list = await query(
      `SELECT a.event_activity_id AS id, e.start_date AS at
       FROM event e
       JOIN event_activity a ON a.event_id = e.event_id
       WHERE e.athlete_id = $1 AND e.type::text = 'ACTIVITY'
         AND e.start_date >= $2 AND a.sport::text = ANY($3)
         AND a.stream IS NOT NULL
       ORDER BY e.start_date`,
      athlete.athlete,
      since,
      RUNNING,
    );
    const runs = [];
    for (const row of list) {
      // The whole value, read once: each `->` would decompress it again
      const [{ stream }] = await query(
        `SELECT a.stream AS stream
         FROM event_activity a WHERE a.event_activity_id = $1`,
        row.id,
      );
      const read = profile(readStream(stream));
      if (!read) {
        withoutStream++;
        continue;
      }
      runs.push({ at: new Date(row.at).getTime(), ...read });
    }
    if (runs.length < minRuns) continue;
    const powered = runs.filter((run) => run.power?.length).length;
    const basis = powered >= 0.8 * runs.length ? 'power' : 'speed';
    const result = replay(
      runs.map((run) => ({ at: run.at, bands: run[basis] ?? [] })),
      random,
      shuffles,
    );
    const share = athlete.trail / athlete.runs;
    const terrain =
      share >= 0.7
        ? 'mostly trail'
        : share <= 0.3
          ? 'mostly road'
          : 'road and trail';
    for (const name of ['all athletes', terrain, `output: ${basis}`]) {
      const sums = group(name);
      sums.athletes++;
      sums.runs += runs.length;
      for (const [rule, count] of Object.entries(result.counts)) {
        for (const key of Object.keys(count))
          sums.counts[rule][key] += count[key];
      }
      for (const key of ['runsPerWindow', 'spread', 'detectable']) {
        if (result[key] !== null) sums[key].push(result[key]);
      }
    }
  }

  const lines = [
    `Training check, false alarms. History: ${days} days, at least ${minRuns} runs with a stream, ${shuffles} random deals per cut-off.`,
    `Athletes read: ${chosen.length} of ${athletes.length} with enough runs. Runs without a usable stream: ${withoutStream}.`,
    'Figures in beats a minute are quartiles over athletes (25 %, median, 75 %).',
  ];
  for (const [name, sums] of groups) {
    lines.push('');
    if (sums.athletes < SMALL_GROUP) {
      lines.push(`${name}: fewer than ${SMALL_GROUP} athletes, not printed.`);
      continue;
    }
    lines.push(`${name}: ${sums.athletes} athletes, ${sums.runs} runs`);
    const figure = (label, values) =>
      lines.push(
        `  ${label}: ${values.length >= SMALL_GROUP ? quartiles(values).join(' / ') : 'too few athletes'}`,
      );
    figure('runs counted per window', sums.runsPerWindow);
    figure('spread between runs', sums.spread);
    figure('smallest change that reads', sums.detectable);
    for (const [rule, count] of Object.entries(sums.counts)) {
      const rate = count.dealt
        ? `${((100 * count.falseAlarms) / count.dealt).toFixed(1)} %`
        : 'none dealt';
      lines.push(
        `  ${rule}: ${count.cutoffs} cut-offs, ${count.open} open, ${count.better} better, ${count.same} same, ${count.worse} worse; false alarms ${rate} of ${count.dealt} random deals`,
      );
    }
  }
  return lines.join('\n');
}

async function main() {
  const option = (name, fallback) => {
    const found = process.argv.find((arg) => arg.startsWith(`--${name}=`));
    return found ? Number(found.split('=')[1]) : fallback;
  };
  const { PrismaClient } = await import('@openathlete/database');
  // One connection, so that the read-only setting holds for every query
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set('connection_limit', '1');
  const prisma = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    await prisma.$executeRawUnsafe('SET default_transaction_read_only = on');
    // A query that hangs must not hold the database
    await prisma.$executeRawUnsafe("SET statement_timeout = '60s'");
    const report = await measure(
      (sql, ...params) => prisma.$queryRawUnsafe(sql, ...params),
      {
        days: option('days', 730),
        minRuns: option('min-runs', 40),
        maxAthletes: option('max-athletes', 0),
        shuffles: option('shuffles', 100),
      },
    );
    console.log(report);
  } finally {
    await prisma.$disconnect();
  }
}

// Run as a file, or piped to `node --input-type=module -`
const direct =
  !process.argv[1] ||
  process.argv[1] === '-' ||
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (direct) {
  main().catch((error) => {
    // The message only: a database error may carry the parameters of its
    // query, an athlete id among them
    console.error(
      String(error?.message ?? error)
        .split('\n')
        .filter((line) => line.trim())
        .at(-1),
    );
    process.exit(1);
  });
}
