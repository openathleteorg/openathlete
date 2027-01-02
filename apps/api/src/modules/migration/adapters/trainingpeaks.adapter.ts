import { MetricType, UserLanguage } from '@openathlete/database';
import { SPORT_TYPE } from '@openathlete/shared';

import { type UploadedFile, contentHash, extensionOf } from '../archive';
import {
  type BundleMetric,
  type BundleSession,
  type MigrationBundle,
  emptyBundle,
  mergeBundles,
} from '../bundle';
import { csvHeader, parseCsv } from '../csv';
import { parseIcs } from '../formats/ics';
import { readWorkoutFiles } from './workout-files.adapter';

/**
 * A TrainingPeaks export, as its "Export Data" page gives it (Settings, or
 * each athlete's settings for a coach), in 12-month slices:
 * - the workout summary CSV: one row per workout, planned and done, with
 *   the coach's and athlete's comments;
 * - the metrics CSV: one row per value (Timestamp, Type, Value);
 * - the zip of workout files: what the athlete's devices recorded, as they
 *   recorded it, imported as activities;
 * - structured workouts exported one by one (.zwo, .fit, .erg, .mrc).
 *
 * Any other CSV with a column of dates is read as a plan, one session per
 * row: what coaches write in a spreadsheet, or have a chatbot write.
 *
 * Written from TrainingPeaks' help pages and the columns public tools read,
 * without an export of our own: a file we do not recognise is listed as
 * unreadable, which puts the import in review rather than losing it.
 */
export function readTrainingPeaks(
  files: Iterable<UploadedFile>,
  language: UserLanguage = UserLanguage.EN,
): MigrationBundle {
  const bundle = emptyBundle();
  // Workouts to the library, recordings to the athlete's history: one file
  // at a time, as the zip of recordings can be large
  function* notCsv(): Generator<UploadedFile> {
    for (const file of files) {
      const extension = extensionOf(file.path);
      if (extension === 'csv') {
        readCsv(file, bundle, language);
      } else if (extension === 'ics') {
        readCalendar(file, bundle);
      } else {
        yield file;
      }
    }
  }
  // Read first: the CSVs fill `bundle` as the generator runs
  const read = readWorkoutFiles(notCsv());
  return mergeBundles([bundle, read]);
}

function readCsv(
  file: UploadedFile,
  bundle: MigrationBundle,
  language: UserLanguage,
) {
  const text = file.bytes.toString('utf8');
  const header = new Set(csvHeader(text));
  if (header.has('workoutday') && header.has('title')) {
    readWorkouts(file.path, parseCsv(text), bundle, COMMENT_LABELS[language]);
  } else if (
    header.has('timestamp') &&
    header.has('type') &&
    header.has('value')
  ) {
    readMetrics(file.path, parseCsv(text), bundle);
  } else if (header.has('cycle start time')) {
    readWhoop(file.path, header, parseCsv(text), bundle);
  } else if (
    !readWeighIns(parseCsv(text), bundle) &&
    !readPlan(file.path, parseCsv(text), bundle)
  ) {
    bundle.unreadable.push({ file: file.path, reason: 'unknown_csv' });
  }
}

/**
 * Planned workouts become planned sessions, past ones included: the
 * calendar keeps the plan next to what was done, which the athlete's
 * watch history brings back. Done-only rows are the watch's to bring.
 */
function readWorkouts(
  path: string,
  rows: Record<string, string>[],
  bundle: MigrationBundle,
  labels: { coach: string; athlete: string },
) {
  for (const [index, row] of rows.entries()) {
    const date = dateOf(row.workoutday);
    const type = row.workouttype?.trim() ?? '';
    if (!date) {
      bundle.warnings.push({
        code: 'row_skipped',
        where: `${path}:${index + 2}`,
      });
      continue;
    }
    if (/^day ?off$/i.test(type)) continue;

    const plannedDuration = hoursToSeconds(row.plannedduration);
    // Files written to be imported into TrainingPeaks name it without the unit
    const plannedDistance = number(
      row.planneddistanceinmeters ?? row.planneddistance,
    );
    const description = row.workoutdescription?.trim() ?? '';
    const planned = Boolean(plannedDuration || plannedDistance || description);
    if (!planned) continue;

    const sport = sportOf(type);
    if (!sport) {
      bundle.warnings.push({
        code: 'unknown_sport',
        where: `${path}:${index + 2}`,
        detail: type,
      });
    }
    const name = row.title?.trim() || type || 'Workout';
    const session: BundleSession = {
      // No id in the export: the row's content is its identity
      externalId: contentHash(
        [
          date,
          name,
          type,
          row.plannedduration,
          row.planneddistanceinmeters ?? row.planneddistance,
          description,
        ].join('|'),
      ),
      date,
      name,
      sport: sport ?? SPORT_TYPE.OTHER,
      description: joinParagraphs([
        description,
        labelled(labels.coach, row.coachcomments),
        labelled(labels.athlete, row.athletecomments),
      ]),
      steps: [],
      plannedDuration,
      plannedDistance,
    };
    bundle.sessions.push(session);
  }
}

/** The comments land in the session's description, under these words */
const COMMENT_LABELS: Record<UserLanguage, { coach: string; athlete: string }> =
  {
    FR: { coach: 'Coach', athlete: 'Athlète' },
    EN: { coach: 'Coach', athlete: 'Athlete' },
    IT: { coach: 'Coach', athlete: 'Atleta' },
    ES: { coach: 'Entrenador', athlete: 'Atleta' },
    PT_BR: { coach: 'Treinador', athlete: 'Atleta' },
    DE: { coach: 'Coach', athlete: 'Athlet' },
    PL: { coach: 'Trener', athlete: 'Zawodnik' },
    NL: { coach: 'Coach', athlete: 'Atleet' },
  };

const poundsToKg = (v: number) => v * 0.45359237;

/** TrainingPeaks' metric names, as the metrics CSV writes them */
const METRICS: Record<
  string,
  { type: MetricType; convert?: (v: number) => number }
> = {
  weight: { type: MetricType.WEIGHT },
  'weight (kg)': { type: MetricType.WEIGHT },
  'weight kilograms': { type: MetricType.WEIGHT },
  'weight (lbs)': { type: MetricType.WEIGHT, convert: poundsToKg },
  'weight pounds': { type: MetricType.WEIGHT, convert: poundsToKg },
  pulse: { type: MetricType.HR_REST },
  'resting heart rate': { type: MetricType.HR_REST },
  // Garmin Connect titles its report exports in the account's language
  'fréquence cardiaque au repos': { type: MetricType.HR_REST },
  'frecuencia cardiaca en reposo': { type: MetricType.HR_REST },
  'frequenza cardiaca a riposo': { type: MetricType.HR_REST },
  'frequência cardíaca em repouso': { type: MetricType.HR_REST },
  ruheherzfrequenz: { type: MetricType.HR_REST },
  rusthartslag: { type: MetricType.HR_REST },
  'tętno spoczynkowe': { type: MetricType.HR_REST },
  hrv: { type: MetricType.RMSSD },
  'sleep hours': { type: MetricType.SLEEP_DURATION },
  'time asleep': { type: MetricType.SLEEP_DURATION },
  'body fat': { type: MetricType.BODY_FAT },
  'body fat percentage': { type: MetricType.BODY_FAT },
  'percent fat': { type: MetricType.BODY_FAT },
  bmi: { type: MetricType.BMI },
  'muscle mass kilograms': { type: MetricType.MUSCLE_MASS },
  // Sleep stages come in decimal hours, as Sleep Hours does
  'time in deep sleep': { type: MetricType.SLEEP_DEEP_DURATION },
  'time in light sleep': { type: MetricType.SLEEP_LIGHT_DURATION },
  'time in rem sleep': { type: MetricType.SLEEP_REM_DURATION },
  'time awake': { type: MetricType.SLEEP_AWAKE_DURATION },
  spo2: { type: MetricType.PULSE_OX_AVG },
};

function readMetrics(
  path: string,
  rows: Record<string, string>[],
  bundle: MigrationBundle,
  names = METRICS,
) {
  const unknown = new Set<string>();
  const metrics = new Map<string, BundleMetric>();
  for (const row of rows) {
    const date = dateOf(row.timestamp);
    const name = row.type?.trim().toLowerCase() ?? '';
    const value = number(row.value);
    const metric = names[name];
    if (!metric) {
      if (name) unknown.add(row.type.trim());
      continue;
    }
    if (!date || value === null) continue;
    // Several values a day: the last one, as the athlete's day ended
    metrics.set(`${metric.type}:${date}`, {
      type: metric.type,
      date,
      value: metric.convert ? metric.convert(value) : value,
    });
  }
  bundle.metrics.push(...metrics.values());
  for (const name of unknown) {
    bundle.warnings.push({ code: 'unknown_metric', where: path, detail: name });
  }
}

const minutesToHours = (v: number) => v / 60;

/** WHOOP's columns, the same in its cycles (physiological_cycles) and sleeps files */
const WHOOP_METRICS: Record<
  string,
  { type: MetricType; convert?: (v: number) => number }
> = {
  'resting heart rate (bpm)': { type: MetricType.HR_REST },
  'heart rate variability (ms)': { type: MetricType.RMSSD },
  'sleep performance %': { type: MetricType.SLEEP_SCORE },
  'respiratory rate (rpm)': { type: MetricType.SLEEP_RESPIRATION_AVG },
  'blood oxygen %': { type: MetricType.SLEEP_SPO2_AVG },
  'asleep duration (min)': {
    type: MetricType.SLEEP_DURATION,
    convert: minutesToHours,
  },
  'light sleep duration (min)': {
    type: MetricType.SLEEP_LIGHT_DURATION,
    convert: minutesToHours,
  },
  'deep (sws) duration (min)': {
    type: MetricType.SLEEP_DEEP_DURATION,
    convert: minutesToHours,
  },
  'rem duration (min)': {
    type: MetricType.SLEEP_REM_DURATION,
    convert: minutesToHours,
  },
  'awake duration (min)': {
    type: MetricType.SLEEP_AWAKE_DURATION,
    convert: minutesToHours,
  },
};

/**
 * WHOOP's data export: one row per "cycle", from one sleep to the next.
 * Its recovery and sleep go to the day the athlete woke up. Workouts come
 * without a recording, and the journal is not training.
 */
function readWhoop(
  path: string,
  header: Set<string>,
  rows: Record<string, string>[],
  bundle: MigrationBundle,
) {
  if (header.has('workout start time')) {
    rows.forEach((_, index) =>
      bundle.warnings.push({
        code: 'activity_without_file',
        where: `${path}:${index + 2}`,
      }),
    );
    return;
  }
  if (header.has('question text')) return;
  const columns = [...header].filter((column) => WHOOP_METRICS[column]);
  readMetrics(
    path,
    rows
      .filter((row) => row.nap !== 'true')
      .flatMap((row) => {
        const date =
          dateOf(row['wake onset']) ?? dateOf(row['cycle start time']);
        return columns.map((column) => ({
          timestamp: date ?? '',
          type: column,
          value: row[column],
        }));
      }),
    bundle,
    WHOOP_METRICS,
  );
}

/** Garmin Connect's weigh-ins headers, in the account's language */
const WEIGH_IN_COLUMNS: [RegExp, MetricType][] = [
  [/^(weight|gewicht|poids|peso|waga)$/, MetricType.WEIGHT],
  [/^(bmi|imc)$/, MetricType.BMI],
  [/fat|fett|graisse|grasa|grasso|gordura|vet$|tłuszcz/, MetricType.BODY_FAT],
  [/musc|muskel|músc|spier|mięś/, MetricType.MUSCLE_MASS],
  [/bone|knochen|oss|ósea|bot|kost/, MetricType.BONE_MASS],
  [/water|wasser|eau|agua|acqua|água|water|wod/, MetricType.BODY_WATER],
];

/**
 * Garmin Connect's weigh-ins export: a row with the day ("30 Dez 2026"),
 * then a row per weigh-in that day, its time first and values with their
 * unit ("65.3 kg", "19.8 %", "--" when the scale did not measure it).
 * False when the file is not one.
 */
function readWeighIns(
  rows: Record<string, string>[],
  bundle: MigrationBundle,
): boolean {
  const columns = Object.keys(rows[0] ?? {});
  if (!/^(time|zeit|heure|hora|ora|tijd|czas)$/.test(columns[0] ?? ''))
    return false;
  const typed = columns.flatMap((column) => {
    const type = WEIGH_IN_COLUMNS.find(([words]) => words.test(column))?.[1];
    return type ? [{ column, type }] : [];
  });
  if (!typed.some(({ type }) => type === MetricType.WEIGHT)) return false;
  const metrics = new Map<string, BundleMetric>();
  let day: string | null = null;
  // The export lists the last weigh-in first: the first one read is the day's
  for (const row of rows) {
    const first = row[columns[0]]?.trim() ?? '';
    const date = monthNameDate(first);
    if (date) {
      day = date;
      continue;
    }
    if (!day) continue;
    for (const { column, type } of typed) {
      const cell = row[column] ?? '';
      const value = number(/-?\d+(?:[.,]\d+)?/.exec(cell)?.[0]);
      const key = `${type}:${day}`;
      if (value === null || metrics.has(key)) continue;
      const pounds = /lb/i.test(cell);
      metrics.set(key, {
        type,
        date: day,
        value: pounds ? poundsToKg(value) : value,
      });
    }
  }
  if (day === null) return false;
  bundle.metrics.push(...metrics.values());
  return true;
}

/** Month names, as their first letters, in the languages Garmin writes */
const MONTHS = [
  ['jan', 'ene', 'gen', 'sty', 'jän'],
  ['feb', 'fév', 'fev', 'lut'],
  ['mar', 'mär', 'mrz', 'mrt'],
  ['apr', 'avr', 'abr', 'kwi'],
  ['may', 'mai', 'mag', 'mei', 'maj'],
  ['jun', 'juin', 'giu', 'cze'],
  ['jul', 'juil', 'lug', 'lip'],
  ['aug', 'aoû', 'aou', 'ago', 'sie'],
  ['sep', 'set', 'wrz'],
  ['oct', 'okt', 'ott', 'out', 'paź', 'paz'],
  ['nov', 'lis'],
  ['dec', 'déc', 'dez', 'dic', 'gru'],
];

/** "30 Dez 2026", "30 déc. 2026", "Dec 30, 2026" */
function monthNameDate(text: string): string | null {
  const found =
    /^(\d{1,2})\.?\s+(\p{L}+)\.?,?\s+(\d{4})$/u.exec(text) ??
    /^(\p{L}+)\.?\s+(\d{1,2}),?\s+(\d{4})$/u.exec(text);
  if (!found) return null;
  const [day, word] = /^\d/.test(found[1])
    ? [found[1], found[2]]
    : [found[2], found[1]];
  const token = word.toLowerCase();
  const month = MONTHS.findIndex((names) =>
    names.some((name) => token.startsWith(name)),
  );
  if (month < 0 || +day < 1 || +day > 31) return null;
  return `${found[3]}-${String(month + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/**
 * A calendar exported as .ics: each day's event a session. Rest days stay
 * out, as in a CSV plan.
 */
function readCalendar(file: UploadedFile, bundle: MigrationBundle) {
  const events = parseIcs(file.bytes.toString('utf8'));
  if (events.length === 0) {
    bundle.unreadable.push({ file: file.path, reason: 'unknown_calendar' });
    return;
  }
  for (const event of events) {
    const name = event.summary;
    if (!name || REST.test(name)) continue;
    const sportIn = (text: string) =>
      SPORT_WORDS.find(([words]) => words.test(text))?.[1];
    const sport =
      sportIn(`${name} ${event.categories}`) ?? sportIn(event.description);
    if (!sport) {
      bundle.warnings.push({
        code: 'unknown_sport',
        where: `${file.path}:${event.date}`,
        detail: name,
      });
    }
    const distance = /(\d+(?:[.,]\d+)?)\s?(mi|miles?|km)\b/i.exec(name);
    bundle.sessions.push({
      externalId: event.uid
        ? `ics:${event.uid}`
        : contentHash([event.date, name, event.description].join('|')),
      date: event.date,
      time: event.time,
      name: name.slice(0, 100),
      sport: sport ?? SPORT_TYPE.OTHER,
      description: event.description || null,
      steps: [],
      plannedDistance: distance
        ? Math.round(
            number(distance[1])! * (/^mi/i.test(distance[2]) ? 1609.344 : 1000),
          )
        : null,
    });
  }
}

const SPORTS: Record<string, SPORT_TYPE> = {
  bike: SPORT_TYPE.CYCLING,
  'mtn bike': SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
  run: SPORT_TYPE.RUNNING,
  swim: SPORT_TYPE.SWIMMING,
  strength: SPORT_TYPE.STRENGTH,
  'xc-ski': SPORT_TYPE.NORDIC_SKI,
  rowing: SPORT_TYPE.ROWING,
  walk: SPORT_TYPE.WALK,
  brick: SPORT_TYPE.TRIATHLON,
  other: SPORT_TYPE.OTHER,
  custom: SPORT_TYPE.OTHER,
  'x-train': SPORT_TYPE.OTHER,
};

function sportOf(type: string): SPORT_TYPE | null {
  return SPORTS[type.trim().toLowerCase()] ?? null;
}

/** The headers a plan names its sessions under, in our languages */
const NAME_HEADER =
  /^(title|titre|título|titulo|titel|name|nom|nome|nombre|naam|workout|séance|seance|session|sessão|sessao|sesión|sesion|training|entraînement|entrainement|treino|entrenamiento|allenamento|trening|type|tipo|type de séance)/i;

const REST =
  /^(rest|day ?off|off|repos|descanso|riposo|rust|ruhetag|ruhe|odpoczynek)\b/i;

/** Words that give a plan row's sport away, in our languages */
const SPORT_WORDS: [RegExp, SPORT_TYPE][] = [
  [
    /swim|natação|natacao|natación|nage|natation|nuoto|schwimm|zwem|pływ/i,
    SPORT_TYPE.SWIMMING,
  ],
  [
    /bike|vélo|velo|cicl|bici|ride|fiets|rad\b|rower|home ?trainer|zwift/i,
    SPORT_TYPE.CYCLING,
  ],
  [
    /strength|muscu|força|forca|fuerza|forza|kracht|kraft|siłow|gym/i,
    SPORT_TYPE.STRENGTH,
  ],
  [
    /run|course|footing|fractionn|corrida|rodagem|longão|carrera|rodaje|corsa|lauf|hardloop|bieg|\/km/i,
    SPORT_TYPE.RUNNING,
  ],
];

/**
 * A plan of any shape: the first column whose cells are dates gives each
 * row its day, a name column (or the next column) its name, and every other
 * column goes to the description, under its header. False when no column
 * holds dates: then it is no plan.
 */
function readPlan(
  path: string,
  rows: Record<string, string>[],
  bundle: MigrationBundle,
): boolean {
  const columns = Object.keys(rows[0] ?? {});
  const cellsOf = (column: string) =>
    rows.map((row) => row[column]?.trim()).filter(Boolean);
  const dateColumn = columns.find((column) => {
    const cells = cellsOf(column);
    const dayFirst = dayFirstIn(cells);
    const dated = cells.filter((cell) => dateOf(cell, dayFirst)).length;
    return cells.length > 0 && dated / cells.length >= 0.8;
  });
  if (dateColumn === undefined) return false;
  const dayFirst = dayFirstIn(cellsOf(dateColumn));
  const others = columns.filter((column) => column !== dateColumn);
  // A day and numbers: a metric's history (Garmin Connect's reports), never
  // sessions named "53"
  if (
    others.every((column) =>
      cellsOf(column).every((cell) => number(cell) !== null),
    )
  ) {
    const known = others.filter((column) => METRICS[column]);
    if (known.length === 0) return false;
    readMetrics(
      path,
      rows.flatMap((row) =>
        known.map((column) => ({
          timestamp: dateOf(row[dateColumn], dayFirst) ?? '',
          type: column,
          value: row[column],
        })),
      ),
      bundle,
    );
    return true;
  }
  const nameColumn =
    others.find((column) => NAME_HEADER.test(column)) ?? others[0];
  const sportOfRow = (row: Record<string, string>) => {
    const text = Object.values(row).join(' ');
    return SPORT_WORDS.find(([words]) => words.test(text))?.[1];
  };
  // A plan of one sport: its rows that name none but state a distance
  // ("10 x 400 m") are of that sport too; stretching or mobility are not
  const sports = new Set(rows.map(sportOfRow).filter(Boolean));
  const onlySport = sports.size === 1 ? [...sports][0] : undefined;

  for (const [index, row] of rows.entries()) {
    const date = dateOf(row[dateColumn], dayFirst);
    const name = nameColumn ? row[nameColumn]?.trim() : '';
    if (!date || !name) {
      if (others.some((column) => row[column]?.trim())) {
        bundle.warnings.push({
          code: 'row_skipped',
          where: `${path}:${index + 2}`,
        });
      }
      continue;
    }
    if (REST.test(name)) continue;
    // The header is lowercased by the reader: give it back its capital
    const description = joinParagraphs(
      others
        .filter((column) => column !== nameColumn && row[column]?.trim())
        .map((column) =>
          labelled(
            column.charAt(0).toUpperCase() + column.slice(1),
            row[column],
          ),
        ),
    );
    const sport =
      sportOfRow(row) ??
      (/\d\s?k?m\b/i.test(Object.values(row).join(' '))
        ? onlySport
        : undefined);
    if (!sport) {
      bundle.warnings.push({
        code: 'unknown_sport',
        where: `${path}:${index + 2}`,
        detail: name,
      });
    }
    bundle.sessions.push({
      externalId: contentHash(
        [date, ...columns.map((column) => row[column])].join('|'),
      ),
      date,
      name: name.slice(0, 100),
      sport: sport ?? SPORT_TYPE.OTHER,
      description,
      steps: [],
    });
  }
  return true;
}

/**
 * "2026-11-30", "2026-11-30 07:12:00", "11/30/2026", or "30/11/2026" when
 * the day comes first
 */
function dateOf(value: string | undefined, dayFirst = false): string | null {
  const text = value?.trim() ?? '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const slashed = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(text);
  if (!slashed) return null;
  const [month, day] = dayFirst
    ? [slashed[2], slashed[1]]
    : [slashed[1], slashed[2]];
  if (+month < 1 || +month > 12 || +day < 1 || +day > 31) return null;
  return `${slashed[3]}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/**
 * Whether a column writes its dates day first: one of them says so with a
 * first number past 12.
 * shortcut: a column of days 1 to 12 only reads month first; ask the
 * uploader's language if a European export ever lands that way
 */
function dayFirstIn(cells: string[]): boolean {
  return cells.some((cell) => {
    const first = /^(\d{1,2})[/.]\d{1,2}[/.]\d{4}/.exec(cell.trim());
    return first !== null && +first[1] > 12;
  });
}

function number(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Durations come in decimal hours: 1.5 is 1 h 30 */
function hoursToSeconds(value: string | undefined): number | null {
  const hours = number(value);
  return hours && hours > 0 ? Math.round(hours * 3600) : null;
}

function labelled(label: string, text: string | undefined): string {
  return text?.trim() ? `${label}: ${text.trim()}` : '';
}

function joinParagraphs(parts: string[]): string | null {
  const text = parts.filter(Boolean).join('\n\n');
  return text || null;
}
