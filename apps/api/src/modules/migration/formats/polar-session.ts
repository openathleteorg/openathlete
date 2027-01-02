import { SPORT_TYPE } from '@openathlete/shared';

/**
 * Polar Flow's account export ("Download your data"): one
 * training-session-….json per recorded session, beside the account's other
 * data (daily activity, sleep, settings), which is not training.
 */
export function isPolarSession(path: string): boolean {
  return /(^|\/)training-session[^/]*\.json$/i.test(path);
}

export function isPolarAccountData(path: string): boolean {
  return /polar-user-data-export/i.test(path) && /\.json$/i.test(path);
}

/** Polar Flow's sport ids, the ones its export names alike */
const SPORTS: Record<string, SPORT_TYPE> = {
  '1': SPORT_TYPE.RUNNING,
  '2': SPORT_TYPE.CYCLING,
  '3': SPORT_TYPE.WALK,
  '11': SPORT_TYPE.HIKING,
  '15': SPORT_TYPE.STRENGTH,
  '17': SPORT_TYPE.RUNNING,
  '18': SPORT_TYPE.CYCLING,
  '23': SPORT_TYPE.SWIMMING,
};

interface PolarSamples {
  type?: string;
  intervalMillis?: number;
  values?: (number | null)[];
}

interface PolarSession {
  name?: string;
  startTime?: string;
  timezoneOffsetMinutes?: number;
  durationMillis?: number;
  distanceMeters?: number;
  calories?: number;
  hrAvg?: number;
  hrMax?: number;
  sport?: { id?: string };
  note?: string;
  exercises?: { samples?: { samples?: PolarSamples[] } }[];
}

export function polarSessionMeta(bytes: Buffer): {
  name: string | null;
  description: string | null;
  sport: SPORT_TYPE;
} {
  const session = JSON.parse(bytes.toString('utf8')) as PolarSession;
  return {
    name: session.name?.trim() || null,
    description: session.note?.trim() || null,
    sport: SPORTS[session.sport?.id ?? ''] ?? SPORT_TYPE.OTHER,
  };
}

/** The sample channels a TCX trackpoint holds */
const CHANNELS: Record<string, (value: number) => string> = {
  HEART_RATE: (v) =>
    `<HeartRateBpm><Value>${Math.round(v)}</Value></HeartRateBpm>`,
  DISTANCE: (v) => `<DistanceMeters>${v}</DistanceMeters>`,
  ALTITUDE: (v) => `<AltitudeMeters>${v}</AltitudeMeters>`,
  CADENCE: (v) => `<Cadence>${Math.round(v)}</Cadence>`,
};

/**
 * The session as a TCX, which the import already reads: its samples become
 * trackpoints. Polar writes local times with their offset.
 * shortcut: routes (GPS) are left out, no export seen with one yet; read
 * `exercises[].routes` once one comes.
 */
export function polarSessionToTcx(bytes: Buffer): Buffer {
  const session = JSON.parse(bytes.toString('utf8')) as PolarSession;
  if (!session.startTime || !session.durationMillis)
    throw new Error('Polar session without a start or a duration');
  const start =
    Date.parse(`${session.startTime.replace(/Z$/, '')}Z`) -
    (session.timezoneOffsetMinutes ?? 0) * 60_000;
  if (Number.isNaN(start)) throw new Error('Polar session with a bad start');

  const points = new Map<number, string[]>();
  for (const exercise of session.exercises ?? []) {
    for (const samples of exercise.samples?.samples ?? []) {
      const write = CHANNELS[samples.type ?? ''];
      const step = samples.intervalMillis;
      if (!write || !step) continue;
      for (const [index, value] of (samples.values ?? []).entries()) {
        // Polar writes 0 where the sensor lost contact, for altitude too, but
        // an altitude below 0 is below sea level
        if (typeof value !== 'number' || value === 0) continue;
        if (value < 0 && samples.type !== 'ALTITUDE') continue;
        const at = start + index * step;
        points.set(at, [...(points.get(at) ?? []), write(value)]);
      }
    }
  }
  const iso = (at: number) => new Date(at).toISOString();
  const trackpoints = [...points.entries()]
    .sort(([a], [b]) => a - b)
    .map(
      ([at, values]) =>
        `<Trackpoint><Time>${iso(at)}</Time>${values.join('')}</Trackpoint>`,
    )
    .join('');
  const optional = (tag: string, value: number | undefined, inner = false) =>
    value && value > 0
      ? inner
        ? `<${tag}><Value>${Math.round(value)}</Value></${tag}>`
        : `<${tag}>${Math.round(value)}</${tag}>`
      : '';
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Other"><Id>${iso(start)}</Id><Lap StartTime="${iso(start)}"><TotalTimeSeconds>${session.durationMillis / 1000}</TotalTimeSeconds>${optional('DistanceMeters', session.distanceMeters)}${optional('Calories', session.calories)}${optional('AverageHeartRateBpm', session.hrAvg, true)}${optional('MaximumHeartRateBpm', session.hrMax, true)}<Track>${trackpoints}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`,
  );
}
