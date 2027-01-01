import { z } from 'zod';

import {
  BestRecordDto,
  RECORD_TYPE,
  bestVdotEffort,
  trainingPaces,
} from '@openathlete/shared';

import { zonedClock } from 'src/common/utils/time-zone';

const round = (value: number, digits = 0) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

/** A speed in m/s as min:ss per km, the format plan_sessions reads */
function pace(speed: number): string {
  const seconds = Math.round(1000 / speed);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export const trainingPacesOutput = z.object({
  vdot: z.number(),
  effort: z
    .object({
      distanceKm: z.number(),
      seconds: z.number(),
      date: z.string(),
    })
    .describe('The best the paces are calculated from'),
  minPerKm: z
    .object({
      easy: z.object({ slowest: z.string(), fastest: z.string() }),
      marathon: z.string(),
      threshold: z.string(),
      interval: z.string(),
      repetition: z.string(),
    })
    .describe('Paces as min:ss per km'),
  explanation: z.string(),
});

/**
 * The training paces of the records page. The first set holding a usable
 * effort is taken: the last 12 months say more of the current level than an old
 * best.
 */
export function summarizeTrainingPaces(
  recordSets: BestRecordDto[][],
  timeZone: string,
): z.infer<typeof trainingPacesOutput> | null {
  for (const records of recordSets) {
    const effort = bestVdotEffort(records);
    const record = records.find(
      ({ type, distance }) =>
        type === RECORD_TYPE.SPEED && distance === effort?.distance,
    );
    if (!effort || !record) continue;
    const paces = trainingPaces(effort.vdot);
    return {
      vdot: round(effort.vdot, 1),
      effort: {
        distanceKm: round(effort.distance / 1000, 3),
        seconds: round(effort.seconds, 1),
        date: zonedClock(new Date(record.date), timeZone).date,
      },
      minPerKm: {
        easy: {
          slowest: pace(paces.easy.slowest),
          fastest: pace(paces.easy.fastest),
        },
        marathon: pace(paces.marathon),
        threshold: pace(paces.threshold),
        interval: pace(paces.interval),
        repetition: pace(paces.repetition),
      },
      explanation:
        "Theoretical paces from Jack Daniels' method (VDOT), calculated from the strongest effort between 1500 m and the marathon, over the last 12 months if there is one, else of all time. Hilly or indoor efforts can skew them.",
    };
  }
  return null;
}
