import {
  type Event,
  type TrainingObjective,
  WORKOUT_TARGET_TYPE,
  type WorkoutStep,
  type ZoneCandidate,
  zoneForTarget,
  zoneReferenceSchema,
  zoneValueForSport,
} from '@openathlete/shared';

// Adapted from PR #106's zwift-workout.ts, commit b8c71e2557dec8958b81661140004438138d680e.
// Keep the file conversion independent of the native Zwift upload transport.
export class WorkoutZwoError extends Error {
  constructor(public readonly reason: 'unsupported' | 'ftp' | 'limit' | 'cue') {
    super(reason);
  }
}

type ExportStep = Pick<
  WorkoutStep,
  | 'orderIndex'
  | 'stepType'
  | 'name'
  | 'notes'
  | 'durationType'
  | 'durationValue'
> & {
  workoutStepId?: number;
  targets: WorkoutStep['targets'];
  repeatBlock?: { repetitions: number; childSteps: ExportStep[] } | null;
  /** Original leaves when consecutive pairs are grouped for export only. */
  intervalSteps?: ExportStep[];
};

export type ZwoCue = { offsetSeconds: number; message: string };
export interface ZwoOptions {
  ftp?: number;
  ramps?: boolean;
  zones?: ZwoZone[];
  /** Offsets are relative to the step; repeated steps repeat their cues. */
  cues?: Record<number, ZwoCue[]>;
}

export type ZwoZone = ZoneCandidate & {
  values: { min: number; max: number; sports?: string[] | null }[];
};

const orderedSteps = (steps: ExportStep[]) =>
  [...steps].sort((a, b) => a.orderIndex - b.orderIndex);

// Only active/recovery pairs with power can retain the interval semantics.
const compactPair = (step: ExportStep) => {
  const children = orderedSteps(step.repeatBlock?.childSteps ?? []);
  return (
    children.length === 2 &&
    children[0].stepType === 'INTERVAL_ACTIVE' &&
    children[1].stepType === 'INTERVAL_REST' &&
    children.every(
      (child) =>
        child.durationType === 'TIME' &&
        child.targets.some((t) => ['POWER', 'ZONE'].includes(t.targetType)),
    )
  );
};

// Compare prescriptions, keeping names, notes and timed cues independent.
const prescription = (step: ExportStep) =>
  JSON.stringify([
    step.durationType,
    step.durationValue,
    step.targets.map((target) => [
      target.targetType,
      target.metricType,
      target.targetValue,
      target.targetMin,
      target.targetMax,
      target.zoneReference,
    ]),
  ]);

function groupedSteps(input: ExportStep[]): ExportStep[] {
  const ordered = orderedSteps(input),
    output: ExportStep[] = [];
  for (let index = 0; index < ordered.length;) {
    const on = ordered[index],
      off = ordered[index + 1];
    const isPair =
      off &&
      compactPair({
        ...on,
        repeatBlock: { repetitions: 1, childSteps: [on, off] },
      });
    let count = 1;
    if (isPair) {
      const onKey = prescription(on),
        offKey = prescription(off);
      while (count < 99 && index + count * 2 + 1 < ordered.length) {
        const nextOn = ordered[index + count * 2],
          nextOff = ordered[index + count * 2 + 1];
        if (
          nextOn.stepType !== 'INTERVAL_ACTIVE' ||
          nextOff.stepType !== 'INTERVAL_REST' ||
          prescription(nextOn) !== onKey ||
          prescription(nextOff) !== offKey
        )
          break;
        count++;
      }
    }
    if (count > 1) {
      output.push({
        ...on,
        stepType: 'REPEAT',
        repeatBlock: { repetitions: count, childSteps: [on, off] },
        intervalSteps: ordered.slice(index, index + count * 2),
      });
      index += count * 2;
    } else {
      output.push(on);
      index++;
    }
  }
  return output;
}

export const zwoCyclingSports = new Set([
  'CYCLING',
  'VIRTUAL_RIDE',
  'GRAVEL_RIDE',
  'MOUNTAIN_BIKE_RIDE',
]);

export const canExportWorkoutZwo = (event: Event) =>
  event.type === 'TRAINING' &&
  zwoCyclingSports.has(event.sport) &&
  !!event.workout?.steps.length;

const escapeXML = (value: string) =>
  value.replace(
    /[<>&"']/g,
    (c) =>
      ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        '"': '&quot;',
        "'": '&apos;',
      })[c]!,
  );

// Keep the file independent of the exporting athlete's display language.
const zwoTagNames: Record<TrainingObjective, string> = {
  RECOVERY: 'Recovery',
  ENDURANCE: 'Endurance',
  TEMPO: 'Tempo',
  SWEET_SPOT: 'Sweet Spot',
  THRESHOLD: 'Threshold',
  VO2_MAX: 'VO2 Max',
  ANAEROBIC: 'Anaerobic',
  SPRINT: 'Sprint',
  STRENGTH: 'Strength',
  MOBILITY: 'Mobility',
  TECHNIQUE: 'Technique',
  CADENCE: 'Cadence',
  CLIMBING: 'Climbing',
};

function serializeTags(objectives: TrainingObjective[] = []) {
  const tags = objectives
    .map((objective) => zwoTagNames[objective])
    .filter(Boolean)
    .map((name) => `<tag name="${escapeXML(name)}"/>`)
    .join('');
  return tags ? `<tags>${tags}</tags>` : '<tags/>';
}

const unsupported = (): never => {
  throw new WorkoutZwoError('unsupported');
};
const number = (value: number | null | undefined) => {
  if (value == null || !Number.isFinite(value) || value < 0)
    return unsupported();
  return value;
};
const bounds = (target: {
  targetValue?: number | null;
  targetMin?: number | null;
  targetMax?: number | null;
}) => {
  if (target.targetValue != null) {
    const value = number(target.targetValue);
    return [value, value] as const;
  }
  const min = number(target.targetMin),
    max = number(target.targetMax);
  if (max < min) return unsupported();
  return [min, max] as const;
};
const numeric = (value: number, decimals = 8) =>
  String(Number(value.toFixed(decimals)));
// Four fraction decimals retain 0.01 percentage points of FTP.
const powerFraction = (value: number) => numeric(value, 4);
const powerPercent = (value: number) => numeric(value * 100, 2);

const MAX_ZWO_BLOCKS = 250;
const MAX_ZWO_SECONDS = 6 * 3600;

/** Check limits without expanding repeats, fetching FTP or building the XML. */
export function exceedsWorkoutZwoLimits(event: Event): boolean {
  if (event.type !== 'TRAINING' || !canExportWorkoutZwo(event)) return false;
  const size = (
    steps: ExportStep[],
    depth = 0,
  ): { blocks: number; seconds: number } => {
    if (depth > 8) return { blocks: Infinity, seconds: Infinity };
    let blocks = 0,
      seconds = 0;
    for (const step of groupedSteps(steps)) {
      if (step.stepType === 'REPEAT') {
        const repeat = step.repeatBlock;
        // Malformed repeats are reported separately by the converter.
        if (
          !repeat ||
          !Number.isInteger(repeat.repetitions) ||
          repeat.repetitions < 1 ||
          repeat.repetitions > 99
        )
          continue;
        const child = size(repeat.childSteps ?? [], depth + 1);
        blocks += compactPair(step) ? 1 : child.blocks * repeat.repetitions;
        seconds += child.seconds * repeat.repetitions;
      } else {
        blocks++;
        if (
          step.durationType === 'TIME' &&
          Number.isFinite(step.durationValue) &&
          (step.durationValue ?? 0) > 0
        )
          seconds += step.durationValue!;
      }
      if (blocks > MAX_ZWO_BLOCKS || seconds > MAX_ZWO_SECONDS) break;
    }
    return { blocks, seconds };
  };
  const total = size(event.workout!.steps);
  return total.blocks > MAX_ZWO_BLOCKS || total.seconds > MAX_ZWO_SECONDS;
}

type TimedCue = ZwoCue & { display: number };
type ZwoBlock = {
  tag: string;
  attributes: Record<string, string>;
  cues: TimedCue[];
};

function serializeBlock({ tag, attributes, cues }: ZwoBlock) {
  const fields = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${value}"`)
    .join('');
  const text = cues
    .map(
      ({ offsetSeconds, display, message }) =>
        `<textevent timeoffset="${numeric(offsetSeconds)}" duration="${numeric(display)}" message="${escapeXML(message)}"/>`,
    )
    .join('');
  return `<${tag}${fields}>${text}</${tag}>`;
}

export function workoutZwo(event: Event, options: ZwoOptions = {}) {
  if (!canExportWorkoutZwo(event) || event.type !== 'TRAINING')
    return unsupported();
  if (exceedsWorkoutZwoLimits(event)) throw new WorkoutZwoError('limit');
  let durationSeconds = 0;
  let hasRanges = false,
    hasRpe = false,
    hasFreeRide = false;
  const steps = (input: ExportStep[], depth = 0): ZwoBlock[] => {
    if (depth > 8) throw new WorkoutZwoError('limit');
    return groupedSteps(input).flatMap((step) => {
      if (step.stepType === 'REPEAT') {
        const block = step.repeatBlock;
        if (
          !block ||
          !Number.isInteger(block.repetitions) ||
          block.repetitions < 1 ||
          block.repetitions > 99 ||
          !block.childSteps?.length
        )
          return unsupported();
        if (compactPair(step)) {
          const before = durationSeconds;
          const rendered = step.intervalSteps
            ? step.intervalSteps.flatMap((leaf) => steps([leaf], depth + 1))
            : steps(block.childSteps, depth + 1);
          const [on, off] = rendered;
          const valid =
            on &&
            off &&
            rendered.every((part, index) => {
              const expected = index % 2 ? off : on;
              return (
                part.tag === 'SteadyState' &&
                part.attributes.Duration === expected.attributes.Duration &&
                part.attributes.Power === expected.attributes.Power &&
                part.attributes.Cadence === expected.attributes.Cadence
              );
            });
          if (!valid || !on || !off)
            return step.intervalSteps
              ? rendered
              : [
                  rendered,
                  ...Array.from({ length: block.repetitions - 1 }, () =>
                    steps(block.childSteps, depth + 1),
                  ),
                ].flat();
          const onDuration = Number(on.attributes.Duration);
          const cycleDuration = onDuration + Number(off.attributes.Duration);
          if (!step.intervalSteps)
            durationSeconds = before + cycleDuration * block.repetitions;
          const cues = Array.from({ length: block.repetitions }, (_, index) => {
            const pair = step.intervalSteps
              ? rendered.slice(index * 2, index * 2 + 2)
              : [on, off];
            return pair.flatMap((part, side) =>
              part.cues.map((cue) => ({
                ...cue,
                offsetSeconds:
                  cue.offsetSeconds + index * cycleDuration + side * onDuration,
              })),
            );
          }).flat();
          const attributes: Record<string, string> = {
            Repeat: String(block.repetitions),
            OnDuration: on.attributes.Duration,
            OffDuration: off.attributes.Duration,
            OnPower: on.attributes.Power,
            OffPower: off.attributes.Power,
          };
          if (on.attributes.Cadence) attributes.Cadence = on.attributes.Cadence;
          if (off.attributes.Cadence)
            attributes.CadenceResting = off.attributes.Cadence;
          return [{ tag: 'IntervalsT', attributes, cues }];
        }
        return Array.from({ length: block.repetitions }, () =>
          steps(block.childSteps, depth + 1),
        ).flat();
      }
      const duration = number(step.durationValue);
      if (step.durationType !== 'TIME' || duration <= 0) return unsupported();
      durationSeconds += duration;
      const targets = step.targets
        .filter((t) => t.targetType !== 'OPEN')
        .map((target) => {
          if (target.targetType !== 'ZONE') return target;
          const reference = zoneReferenceSchema.safeParse(target.zoneReference);
          const zone = zoneForTarget(
            {
              targetType: WORKOUT_TARGET_TYPE.ZONE,
              targetValue: target.targetValue,
              zoneReference: reference.success ? reference.data : null,
            },
            options.zones ?? [],
            event.sport,
          );
          if (!zone || zone.type !== 'POWER') return unsupported();
          const value = zoneValueForSport(zone.values, event.sport);
          if (!value) return unsupported();
          return {
            ...target,
            targetType: 'POWER' as const,
            metricType: null,
            targetValue: null,
            targetMin: value.min,
            targetMax: value.max,
          };
        });
      if (
        targets.some((t) => !['POWER', 'CADENCE', 'RPE'].includes(t.targetType))
      )
        return unsupported();
      const power = targets.filter((t) => t.targetType === 'POWER');
      const cadence = targets.filter((t) => t.targetType === 'CADENCE');
      const rpe = targets.filter((t) => t.targetType === 'RPE');
      if (power.length > 1 || cadence.length > 1 || rpe.length > 1)
        return unsupported();
      const annotations = [step.name, step.notes].filter(Boolean) as string[];
      let tag = 'FreeRide';
      const attributes: Record<string, string> = {
        Duration: numeric(duration),
      };
      if (power[0]) {
        const target = power[0];
        if (target.metricType && target.metricType !== 'FTP_CYCLING')
          return unsupported();
        if (
          !target.metricType &&
          (!options.ftp || !Number.isFinite(options.ftp) || options.ftp <= 0)
        )
          throw new WorkoutZwoError('ftp');
        const divisor = target.metricType ? 1 : options.ftp!;
        const raw = bounds(target),
          low = raw[0] / divisor,
          high = raw[1] / divisor;
        if (high > 5) return unsupported();
        const ramp =
          options.ramps !== false &&
          !step.targets.some((target) => target.targetType === 'ZONE') &&
          low !== high &&
          ['WARMUP', 'COOLDOWN'].includes(step.stepType);
        const start = step.stepType === 'COOLDOWN' ? high : low,
          end = step.stepType === 'COOLDOWN' ? low : high;
        if (low !== high) {
          hasRanges = true;
          annotations.push(
            ramp
              ? `${powerPercent(start)} → ${powerPercent(end)}% FTP`
              : `${powerPercent(low)}–${powerPercent(high)}% FTP`,
          );
        }
        if (ramp) {
          tag = step.stepType === 'WARMUP' ? 'Warmup' : 'Cooldown';
          // In ZWO these attributes mean start/end, including a decreasing cooldown.
          attributes.PowerLow = powerFraction(start);
          attributes.PowerHigh = powerFraction(end);
        } else {
          tag = 'SteadyState';
          attributes.Power = powerFraction((low + high) / 2);
        }
      } else hasFreeRide = true;
      if (cadence[0]) {
        if (cadence[0].metricType) return unsupported();
        const [low, high] = bounds(cadence[0]);
        if (low <= 0 || high > 300) return unsupported();
        attributes.Cadence = numeric((low + high) / 2);
        if (low !== high) {
          hasRanges = true;
          annotations.push(`${numeric(low)}–${numeric(high)} rpm`);
        }
      }
      if (rpe[0]) {
        if (rpe[0].metricType) return unsupported();
        const [low, high] = bounds(rpe[0]);
        if (low < 1 || high > 10) return unsupported();
        hasRpe = true;
        annotations.push(
          `RPE ${numeric(low)}${low === high ? '' : `–${numeric(high)}`}/10`,
        );
      }
      const cues =
        step.workoutStepId == null
          ? []
          : (options.cues?.[step.workoutStepId] ?? []);
      if (
        cues.some(
          (c) =>
            !Number.isFinite(c.offsetSeconds) ||
            c.offsetSeconds < 0 ||
            c.offsetSeconds >= duration ||
            !c.message.trim(),
        )
      )
        throw new WorkoutZwoError('cue');
      const messages: ZwoCue[] = [
        ...(annotations.length
          ? [{ offsetSeconds: 0, message: annotations.join(' — ') }]
          : []),
        ...cues,
      ];
      const byOffset = new Map<number, ZwoCue>();
      for (const cue of messages) {
        const existing = byOffset.get(cue.offsetSeconds);
        byOffset.set(cue.offsetSeconds, {
          offsetSeconds: cue.offsetSeconds,
          message: existing
            ? `${existing.message} — ${cue.message}`
            : cue.message,
        });
      }
      const ordered = [...byOffset.values()].sort(
        (a, b) => a.offsetSeconds - b.offsetSeconds,
      );
      const timedCues = ordered.map((cue, index) => {
        const until = ordered[index + 1]?.offsetSeconds ?? duration;
        // Allow orientation plus roughly 150 words/minute, accounting for long words.
        const words = cue.message.trim().split(/\s+/u).length;
        const readingSeconds = Math.max(
          15,
          Math.ceil(
            Math.max(words / 2.5, Array.from(cue.message).length / 12) + 2,
          ),
        );
        // Never extend a cue beyond the next cue or its own workout block.
        const display = Math.min(readingSeconds, until - cue.offsetSeconds);
        return { ...cue, display };
      });
      return [{ tag, attributes, cues: timedCues }];
    });
  };
  const xmlSteps = steps(event.workout!.steps);
  if (!xmlSteps.length) return unsupported();
  if (xmlSteps.length > MAX_ZWO_BLOCKS) throw new WorkoutZwoError('limit');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<workout_file><author>OpenAthlete</author><name>${escapeXML(event.name)}</name><description>${escapeXML(event.description ?? '')}</description><sportType>bike</sportType>${serializeTags(event.objectives)}<workout>${xmlSteps.map(serializeBlock).join('')}</workout></workout_file>`;
  return { xml, durationSeconds, hasRanges, hasRpe, hasFreeRide };
}

export function workoutZwoFileName(event: Pick<Event, 'name' | 'startDate'>) {
  const name =
    event.name
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'workout';
  const date = new Date(event.startDate);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `${day}-${name}.zwo`;
}
