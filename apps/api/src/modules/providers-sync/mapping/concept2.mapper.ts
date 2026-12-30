import { z } from 'zod';

import { SportType } from '@openathlete/database';

import { validTimeZone, zonedInstant } from '../../../common/utils/time-zone';
import { ImportedActivity } from '../base/provider-import.interface';

const heartRateSchema = z
  .union([
    z.number().nonnegative(),
    z
      .string()
      .regex(/^\d+(?:\.\d+)?$/)
      .transform(Number),
  ])
  .nullish();

export const concept2ResultSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2})?$/),
  date_utc: z.string().nullish(),
  timezone: z.string().nullish(),
  type: z.enum([
    'rower',
    'dynamic',
    'slides',
    'skierg',
    'bike',
    'paddle',
    'water',
    'snow',
    'rollerski',
    'multierg',
  ]),
  distance: z.number().nonnegative(),
  time: z.number().nonnegative(),
  rest_time: z.number().nonnegative().nullish(),
  heart_rate: z
    .object({
      average: heartRateSchema,
      max: heartRateSchema,
    })
    .nullish(),
});

export type Concept2Result = z.infer<typeof concept2ResultSchema>;

const sports: Record<Concept2Result['type'], SportType> = {
  rower: SportType.ROWING,
  dynamic: SportType.ROWING,
  slides: SportType.ROWING,
  skierg: SportType.NORDIC_SKI,
  bike: SportType.CYCLING,
  paddle: SportType.CANOEING,
  water: SportType.ROWING,
  snow: SportType.NORDIC_SKI,
  rollerski: SportType.ROLLER_SKI,
  multierg: SportType.WORKOUT,
};

export function concept2Activity(
  result: Concept2Result,
  athleteTimeZone: string | null,
): ImportedActivity {
  const duration = Math.round(result.time / 10);
  const elapsed = Math.round((result.time + (result.rest_time ?? 0)) / 10);
  const [day, clock = '00:00:00'] = result.date.replace('T', ' ').split(' ');
  let endDate: Date;
  if (clock === '00:00:00') {
    // Entered by hand with a day only: counting back from midnight would put
    // it on the day before. It starts at noon, as sessions without a time do
    const noon = zonedInstant(
      day,
      '12:00',
      validTimeZone(result.timezone ?? athleteTimeZone),
    );
    endDate = new Date(noon.getTime() + elapsed * 1000);
  } else if (result.date_utc) {
    endDate = new Date(`${result.date_utc.replace(' ', 'T')}Z`);
  } else {
    endDate = zonedInstant(
      day,
      clock.slice(0, 5),
      validTimeZone(result.timezone ?? athleteTimeZone),
    );
    endDate = new Date(endDate.getTime() + Number(clock.slice(6, 8)) * 1000);
  }
  if (!Number.isFinite(endDate.getTime())) {
    throw new Error(`Invalid Concept2 date for result ${result.id}`);
  }
  return {
    externalId: `concept2-${result.id}`,
    name: `Concept2 ${result.type}`,
    startDate: new Date(endDate.getTime() - elapsed * 1000),
    endDate,
    sport: sports[result.type],
    distance: result.distance,
    duration,
    raw: result,
  };
}
