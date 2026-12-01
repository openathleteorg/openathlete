import {
  type CreateWorkoutStepDto,
  type CreateWorkoutStepTarget,
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import {
  type ImportWarning,
  type ImportedWorkout,
  WorkoutFileError,
} from './imported-workout';

/**
 * Reads ERG (minutes and watts) and MRC (minutes and % of FTP) files, the
 * indoor-trainer formats TrainingPeaks, Final Surge and Xert export.
 *
 * The data is a power profile: points of (minutes, value), where two points
 * at the same minute make a step and two different values a ramp. Each span
 * between points becomes a step. An ERG in watts becomes FTP shares when its
 * header gives the FTP, absolute watts otherwise.
 */
export function parseErgMrc(text: string): ImportedWorkout {
  const sections = readSections(text);
  const header = sections.get('COURSE HEADER');
  const data = sections.get('COURSE DATA');
  if (!header || !data) {
    throw new WorkoutFileError(
      'not_this_format',
      'No [COURSE HEADER] and [COURSE DATA]',
    );
  }

  const fields = readHeader(header);
  const columns = (fields.columns ?? '').toUpperCase();
  const percent = columns.includes('PERCENT');
  if (!percent && !columns.includes('WATTS')) {
    throw new WorkoutFileError(
      'malformed',
      `Unknown columns "${fields.columns ?? ''}"`,
    );
  }
  const ftp = Number(fields.FTP);
  const share = percent
    ? (value: number) => value / 100
    : ftp > 0
      ? (value: number) => value / ftp
      : null;

  const points = readPoints(data);
  if (points.length < 2) {
    throw new WorkoutFileError('empty', 'Fewer than two points');
  }
  const messages = readMessages(sections.get('COURSE TEXT'));

  const warnings: ImportWarning[] = [];
  const steps: CreateWorkoutStepDto[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [start, from] = points[i];
    const [end, to] = points[i + 1];
    if (end <= start) continue;
    if (from !== to) {
      warnings.push({ code: 'ramp_as_range', detail: `${from}-${to}` });
    }
    const seconds = Math.round((end - start) * 60);
    const startSeconds = Math.round(start * 60);
    const notes = messages
      .filter((m) => m.at >= startSeconds && m.at < startSeconds + seconds)
      .map((m) => m.text);
    steps.push({
      stepType: WORKOUT_STEP_TYPE.STEADY,
      name: null,
      durationType: WORKOUT_DURATION_TYPE.TIME,
      durationValue: seconds,
      notes: notes.length ? notes.join('\n') : null,
      targets: [powerTarget(from, to, share)],
    });
  }
  if (steps.length === 0) {
    throw new WorkoutFileError('empty', 'No span with a duration');
  }
  labelEnds(steps, points);

  return {
    name: fields['FILE NAME'] || fields.DESCRIPTION || null,
    description:
      fields.DESCRIPTION && fields.DESCRIPTION !== fields['FILE NAME']
        ? fields.DESCRIPTION
        : null,
    sport: SPORT_TYPE.CYCLING,
    steps,
    warnings,
  };
}

function readSections(text: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const marker = /^\[(END )?([A-Z ]+)\]$/i.exec(line);
    if (marker) {
      const name = marker[2].toUpperCase().trim();
      if (marker[1]) {
        current = null;
      } else {
        current = [];
        sections.set(name, current);
      }
      continue;
    }
    if (current && line) current.push(line);
  }
  return sections;
}

/**
 * "KEY = value" lines, and the column line ("MINUTES WATTS") under the
 * `columns` key
 */
function readHeader(lines: string[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const line of lines) {
    const pair = /^([^=]+?)\s*=\s*(.*)$/.exec(line);
    if (pair) {
      fields[pair[1].trim().toUpperCase()] = pair[2].trim();
    } else if (/MINUTES/i.test(line)) {
      fields.columns = line;
    }
  }
  return fields;
}

function readPoints(lines: string[]): [number, number][] {
  const points: [number, number][] = [];
  for (const line of lines) {
    const [minutes, value] = line.split(/\s+/).map(Number);
    if (Number.isFinite(minutes) && Number.isFinite(value)) {
      points.push([minutes, value]);
    }
  }
  return points;
}

/** [COURSE TEXT]: "seconds<TAB>message<TAB>duration" */
function readMessages(lines: string[] | undefined) {
  return (lines ?? [])
    .map((line) => {
      const [at, text] = line.split('\t');
      return { at: Number(at), text: text?.trim() ?? '' };
    })
    .filter((m) => Number.isFinite(m.at) && m.text);
}

function powerTarget(
  from: number,
  to: number,
  share: ((value: number) => number) | null,
): CreateWorkoutStepTarget {
  const convert = (value: number) =>
    share ? Math.round(share(value) * 1000) / 1000 : Math.round(value);
  const min = convert(Math.min(from, to));
  const max = convert(Math.max(from, to));
  const metricType = share ? METRIC_TYPE.FTP_CYCLING : null;
  return min === max
    ? { targetType: WORKOUT_TARGET_TYPE.POWER, targetValue: min, metricType }
    : {
        targetType: WORKOUT_TARGET_TYPE.POWER,
        targetMin: min,
        targetMax: max,
        metricType,
      };
}

/** A climbing first span reads as a warmup, a falling last one a cooldown */
function labelEnds(steps: CreateWorkoutStepDto[], points: [number, number][]) {
  // Spans with a duration, in the order the steps were made from them
  const spans = points
    .slice(0, -1)
    .map(
      (point, i) =>
        [point[1], points[i + 1][1], points[i + 1][0] > point[0]] as const,
    )
    .filter(([, , lasts]) => lasts);
  const [firstFrom, firstTo] = spans[0];
  if (firstTo > firstFrom) steps[0].stepType = WORKOUT_STEP_TYPE.WARMUP;
  const [lastFrom, lastTo] = spans[spans.length - 1];
  if (steps.length > 1 && lastTo < lastFrom) {
    steps[steps.length - 1].stepType = WORKOUT_STEP_TYPE.COOLDOWN;
  }
}
