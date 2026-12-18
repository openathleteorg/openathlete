import { XMLParser } from 'fast-xml-parser';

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
 * Reads a Zwift workout file (.zwo). TrainingPeaks, intervals.icu, Xert,
 * Final Surge and Zwift itself export this format.
 *
 * There is no official spec; the community reference is
 * https://github.com/h4l/zwift-workout-file-reference. Power is a share of
 * FTP (0.75 = 75 %); in a run workout the same attribute is a share of
 * threshold pace.
 */
export function parseZwo(xml: string): ImportedWorkout {
  const root = readRoot(xml);
  const warnings: ImportWarning[] = [];
  const sportText = textOf(root, 'sporttype')?.toLowerCase();
  const sport = sportText === 'run' ? SPORT_TYPE.RUNNING : SPORT_TYPE.CYCLING;
  // Run workouts may count in meters instead of seconds
  const byDistance = textOf(root, 'durationtype')?.toLowerCase() === 'distance';
  const workout = childrenOf(root, 'workout');
  if (!workout) {
    throw new WorkoutFileError('malformed', 'No <workout> element');
  }

  const context: Context = { sport, byDistance, warnings };
  const steps: CreateWorkoutStepDto[] = [];
  for (const node of workout) {
    const tag = tagOf(node);
    if (!tag) continue;
    const step = readElement(tag, attributesOf(node), node, context);
    if (step) steps.push(step);
  }
  if (steps.length === 0) {
    throw new WorkoutFileError('empty', 'The workout has no steps');
  }

  return {
    name: textOf(root, 'name') ?? null,
    description: textOf(root, 'description') ?? null,
    sport,
    steps,
    warnings,
  };
}

interface Context {
  sport: SPORT_TYPE;
  byDistance: boolean;
  warnings: ImportWarning[];
}

type Attributes = Record<string, string>;
type XmlNode = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  preserveOrder: true,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
  // Tag names vary in case between exporters (SteadyState, steadystate)
  transformTagName: (name) => name.toLowerCase(),
  transformAttributeName: (name) => name.toLowerCase(),
  processEntities: true,
});

function readRoot(xml: string): XmlNode[] {
  let document: XmlNode[];
  try {
    document = parser.parse(xml) as XmlNode[];
  } catch (error) {
    throw new WorkoutFileError(
      'malformed',
      error instanceof Error ? error.message : 'Unreadable XML',
    );
  }
  const root = document.find((node) => 'workout_file' in node);
  if (!root) {
    throw new WorkoutFileError('not_this_format', 'No <workout_file> root');
  }
  return root.workout_file as XmlNode[];
}

function tagOf(node: XmlNode): string | null {
  return (
    Object.keys(node).find((key) => key !== ':@' && key !== '#text') ?? null
  );
}

function attributesOf(node: XmlNode): Attributes {
  return (node[':@'] as Attributes | undefined) ?? {};
}

function childrenOf(nodes: XmlNode[], tag: string): XmlNode[] | null {
  const node = nodes.find((n) => tag in n);
  return node ? (node[tag] as XmlNode[]) : null;
}

function textOf(nodes: XmlNode[], tag: string): string | undefined {
  const children = childrenOf(nodes, tag);
  const text = children?.find((n) => '#text' in n)?.['#text'];
  const value = text === undefined ? undefined : String(text).trim();
  return value ? value : undefined;
}

function num(attributes: Attributes, ...names: string[]): number | null {
  for (const name of names) {
    const raw = attributes[name];
    if (raw === undefined || raw === '') continue;
    const value = Number(raw);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function readElement(
  tag: string,
  attributes: Attributes,
  node: XmlNode,
  context: Context,
): CreateWorkoutStepDto | null {
  const notes = messagesOf(node);
  switch (tag) {
    case 'warmup':
    case 'cooldown':
    case 'ramp': {
      const low = num(attributes, 'powerlow');
      const high = num(attributes, 'powerhigh');
      const type =
        tag === 'warmup'
          ? WORKOUT_STEP_TYPE.WARMUP
          : tag === 'cooldown'
            ? WORKOUT_STEP_TYPE.COOLDOWN
            : WORKOUT_STEP_TYPE.STEADY;
      if (low !== null && high !== null && low !== high) {
        context.warnings.push({
          code: 'ramp_as_range',
          detail: `${tag} ${low}-${high}`,
        });
      }
      return step(context, type, attributes, notes, [
        ...intensity(context, low, high),
        ...cadence(attributes, 'cadence'),
      ]);
    }
    case 'steadystate': {
      const power = num(attributes, 'power');
      const low = num(attributes, 'powerlow') ?? power;
      const high = num(attributes, 'powerhigh') ?? power;
      return step(context, WORKOUT_STEP_TYPE.STEADY, attributes, notes, [
        ...intensity(context, low, high),
        ...cadence(attributes, 'cadence'),
      ]);
    }
    case 'intervalst': {
      const repeat = Math.round(num(attributes, 'repeat') ?? 1);
      const onPower = num(attributes, 'onpower');
      const offPower = num(attributes, 'offpower');
      const on = step(
        context,
        WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
        { duration: attributes.onduration ?? '' },
        notes,
        [
          ...intensity(
            context,
            num(attributes, 'poweronlow') ?? onPower,
            num(attributes, 'poweronhigh') ?? onPower,
          ),
          ...cadence(attributes, 'cadence'),
        ],
      );
      const off = step(
        context,
        WORKOUT_STEP_TYPE.INTERVAL_REST,
        { duration: attributes.offduration ?? '' },
        null,
        [
          ...intensity(
            context,
            num(attributes, 'powerofflow') ?? offPower,
            num(attributes, 'poweroffhigh') ?? offPower,
          ),
          ...cadence(attributes, 'cadenceresting'),
        ],
      );
      return {
        stepType: WORKOUT_STEP_TYPE.REPEAT,
        targets: [],
        repeatBlock: {
          repetitions: Math.min(Math.max(repeat, 1), 99),
          childSteps: [on, off],
        },
      };
    }
    case 'freeride':
    case 'free':
      return step(context, WORKOUT_STEP_TYPE.FREE, attributes, notes, [
        ...cadence(attributes, 'cadence'),
      ]);
    case 'maxeffort':
      return step(
        context,
        WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
        attributes,
        joinNotes('Max effort', notes),
        [],
      );
    case 'textevent':
    case 'textnotification':
      // Loose messages outside a step: nothing to attach them to
      return null;
    default:
      context.warnings.push({ code: 'unknown_element', detail: tag });
      return null;
  }
}

function step(
  context: Context,
  stepType: WORKOUT_STEP_TYPE,
  attributes: Attributes,
  notes: string | null,
  targets: Target[],
): CreateWorkoutStepDto {
  const duration = num(attributes, 'duration');
  return {
    stepType,
    name: null,
    durationType:
      duration === null
        ? WORKOUT_DURATION_TYPE.OPEN
        : context.byDistance
          ? WORKOUT_DURATION_TYPE.DISTANCE
          : WORKOUT_DURATION_TYPE.TIME,
    durationValue: duration,
    notes,
    targets,
  };
}

type Target = CreateWorkoutStepTarget;

function intensity(
  context: Context,
  low: number | null,
  high: number | null,
): Target[] {
  if (low === null && high === null) return [];
  const min = Math.min(low ?? high!, high ?? low!);
  const max = Math.max(low ?? high!, high ?? low!);
  if (!(min > 0)) return [];

  // In a run workout the attribute is a share of threshold pace
  const [targetType, metricType] =
    context.sport === SPORT_TYPE.RUNNING
      ? [WORKOUT_TARGET_TYPE.PACE, METRIC_TYPE.PACE_THRESHOLD]
      : [WORKOUT_TARGET_TYPE.POWER, METRIC_TYPE.FTP_CYCLING];
  return [
    min === max
      ? { targetType, targetValue: round(min), metricType }
      : {
          targetType,
          targetMin: round(min),
          targetMax: round(max),
          metricType,
        },
  ];
}

function cadence(attributes: Attributes, name: string): Target[] {
  const value = num(attributes, name);
  return value && value > 0
    ? [{ targetType: WORKOUT_TARGET_TYPE.CADENCE, targetValue: value }]
    : [];
}

function messagesOf(node: XmlNode): string | null {
  const tag = tagOf(node);
  const children = (tag ? node[tag] : null) as XmlNode[] | null;
  if (!Array.isArray(children)) return null;
  const messages = children
    .filter((child) => 'textevent' in child)
    .map((child) => attributesOf(child).message?.trim())
    .filter((message): message is string => Boolean(message));
  return messages.length ? messages.join('\n') : null;
}

function joinNotes(...parts: (string | null)[]): string | null {
  const text = parts.filter(Boolean).join('\n');
  return text || null;
}

/** Shares of FTP to the thousandth, as the builder stores them */
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
