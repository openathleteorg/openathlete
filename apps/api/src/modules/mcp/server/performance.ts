import { z } from 'zod';

import {
  BestRecordDto,
  METRIC_REGISTRY,
  SPORT_TYPE,
  coherenceAnchors,
  criticalFit,
  missingDistances,
  predictionAnchor,
  racePredictions,
  recordCoherence,
  speedRecords,
} from '@openathlete/shared';

import { zonedClock } from 'src/common/utils/time-zone';

const round = (value: number, digits = 0) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

const km = (metres: number) => round(metres / 1000, 3);

/** "25:46", "1:55:10" */
function clock(seconds: number): string {
  const total = Math.round(seconds);
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = pad(total % 60);
  return hours ? `${hours}:${pad(minutes)}:${rest}` : `${minutes}:${rest}`;
}

// Factories: a schema reused within one output becomes a $ref
const trust = () => ({
  verdict: z
    .string()
    .describe(
      '"reserved": backed by the literature, within limits. "estimate": useful but without solid validation, to be presented as such',
    ),
  explanation: z.string(),
});

const anchorSchema = () =>
  z
    .object({
      distanceKm: z.number(),
      seconds: z.number(),
      display: z.string(),
      date: z.string(),
    })
    .describe('The record the other distances are read from');

export const performanceOutput = z.object({
  critical: z
    .object({
      kind: z.enum(['speed', 'power']),
      critical: z.number().describe('m/s for a speed, W for a power'),
      margin: z
        .number()
        .describe('Half width of the 95% interval, in the same unit'),
      reserve: z
        .number()
        .describe('Work above it: metres for a speed, joules for a power'),
      pace: z.string().optional().describe('The speed as min:ss per km'),
      efforts: z
        .array(z.object({ seconds: z.number(), work: z.number() }))
        .describe('Bests it is fitted on, with metres or joules as work'),
      ...trust(),
    })
    .nullable()
    .describe(
      'Critical speed (running) or power (cycling) from the bests of the period; null without three efforts of 2 to 20 minutes that fit',
    ),
  predictions: z
    .object({
      anchor: anchorSchema(),
      races: z.array(
        z.object({
          distanceKm: z.number(),
          fast: z.number().describe('Seconds'),
          slow: z.number().describe('Seconds'),
          display: z.string().describe('The range, to quote as a range'),
          fastExponent: z.number(),
          slowExponent: z.number(),
        }),
      ),
      ...trust(),
    })
    .nullable()
    .describe(
      'Likely race times, running only, from a best of the last 12 months whatever the period asked; null without a 3, 5 or 10 km best',
    ),
  coherence: z
    .object({
      anchor: anchorSchema(),
      records: z.array(
        z.object({
          distanceKm: z.number(),
          fast: z.string().describe('min:ss per km'),
          expected: z.string().describe('min:ss per km'),
          slow: z.string().describe('min:ss per km'),
          actual: z.string().describe("The record's own pace, min:ss per km"),
        }),
      ),
      missingDistancesKm: z
        .array(z.number())
        .describe('Distances without a record'),
      ...trust(),
    })
    .nullable()
    .describe(
      'Whether the all-time running records agree: the pace of each against what the shortest one implies; null without a longer record to compare',
    ),
});

// The wording of the page's own popovers, in English as the other tools
const EXPLANATIONS = {
  criticalSpeed:
    'The speed the best efforts of 2 to 20 minutes point to, near the limit of what is sustainable. These are bests from training, not maximal tests, so it can read low. Not tested on trails.',
  criticalPower:
    'The power the best efforts of 2 to 20 minutes point to, near the limit of what is sustainable. These are bests from training, not maximal tests: individual gaps to a lab protocol can reach tens of watts.',
  racePrediction:
    'A range drawn from one best, with the usual distance-time exponents. The marathon range is wider, as most runners fade more than the formula. It assumes training for that distance and flat roads; it does not predict trail or ultra races.',
  recordCoherence:
    'Each record against the pace another one implies. Slower than the range: that distance has room to improve. Exponents vary across runners, and bests from training are not always maximal: a check, not a prediction.',
} as const;

const trustOf = (metric: keyof typeof EXPLANATIONS) => ({
  verdict: METRIC_REGISTRY[metric].verdict,
  explanation: `${EXPLANATIONS[metric]} Formula: ${METRIC_REGISTRY[metric].formula}`,
});

/** The performance tab of the statistics page, from an athlete's records */
export function summarizePerformance(
  sport: SPORT_TYPE,
  timeZone: string,
  records: {
    /** Bests of the period asked */
    period: BestRecordDto[];
    /** Bests of the last 12 months */
    year: BestRecordDto[];
    allTime: BestRecordDto[];
  },
): z.infer<typeof performanceOutput> {
  const fit = criticalFit(records.period, sport);
  // Riegel's exponents come from road running
  const running = sport === SPORT_TYPE.RUNNING;
  const yearAnchor = running ? predictionAnchor(records.year) : null;
  const predicted = yearAnchor && racePredictions(records.year);
  // The shortest distance, where the page's card starts too
  const [anchorDistance] = running ? coherenceAnchors(records.allTime) : [];
  const anchor = speedRecords(records.allTime).find(
    ({ distance }) => distance === anchorDistance,
  );
  const compared = anchor
    ? recordCoherence(records.allTime, anchorDistance).flatMap((point) =>
        point.distance > anchorDistance && point.actual !== null
          ? [{ ...point, actual: point.actual }]
          : [],
      )
    : [];
  const describeAnchor = (distance: number, record: BestRecordDto) => ({
    distanceKm: km(distance),
    seconds: round(record.value, 1),
    display: clock(record.value),
    date: zonedClock(new Date(record.date), timeZone).date,
  });

  return {
    critical: fit && {
      kind: fit.kind,
      critical: round(fit.critical, fit.kind === 'speed' ? 2 : 0),
      margin: round(fit.margin, fit.kind === 'speed' ? 2 : 0),
      reserve: round(fit.reserve),
      ...(fit.kind === 'speed' && { pace: clock(1000 / fit.critical) }),
      efforts: fit.efforts.map(({ seconds, work }) => ({
        seconds: round(seconds, 1),
        work: round(work),
      })),
      ...trustOf(fit.kind === 'speed' ? 'criticalSpeed' : 'criticalPower'),
    },
    predictions:
      yearAnchor && predicted
        ? {
            anchor: describeAnchor(yearAnchor.distance, yearAnchor),
            races: predicted.races.map(({ distance, fast, slow, ...race }) => ({
              distanceKm: km(distance),
              fast: round(fast),
              slow: round(slow),
              display: `${clock(fast)} - ${clock(slow)}`,
              ...race,
            })),
            ...trustOf('racePrediction'),
          }
        : null,
    coherence:
      anchor && compared.length > 0
        ? {
            anchor: describeAnchor(anchorDistance, anchor),
            records: compared.map(
              ({ distance, fast, expected, slow, actual }) => ({
                distanceKm: km(distance),
                fast: clock(fast),
                expected: clock(expected),
                slow: clock(slow),
                actual: clock(actual),
              }),
            ),
            missingDistancesKm: missingDistances(records.allTime).map(km),
            ...trustOf('recordCoherence'),
          }
        : null,
  };
}
