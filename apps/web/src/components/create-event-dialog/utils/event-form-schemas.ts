import { m } from '@/paraglide/messages';
import { z } from 'zod';

import {
  COMPETITION_PRIORITY,
  type CreateEventDto,
  EVENT_TYPE,
  type Event,
  MAX_COMPETITION_LINKS,
  type QuestionnaireEvent,
  SPORT_TYPE,
  competitionDetailsSchema,
  httpsUrlSchema,
  trainingObjectivesSchema,
} from '@openathlete/shared';

/** The events this dialog writes: questionnaires are placed apart */
export type DialogEventType = Exclude<EVENT_TYPE, EVENT_TYPE.QUESTIONNAIRE>;
export type DialogEvent = Exclude<Event, QuestionnaireEvent>;
export type DialogCreateEventDto = Exclude<
  CreateEventDto,
  { type: EVENT_TYPE.QUESTIONNAIRE }
>;

export const isDialogEvent = (event: Event): event is DialogEvent =>
  event.type !== EVENT_TYPE.QUESTIONNAIRE;

// Base schema for all event types
export const baseEventFormSchema = z.object({
  startDate: z
    .union([z.date(), z.string()])
    .transform((val) => (val instanceof Date ? val : new Date(val)))
    .pipe(
      z.date({
        required_error: m.required(),
      }),
    )
    .optional(),
  endDate: z
    .union([z.date(), z.string()])
    .transform((val) => (val instanceof Date ? val : new Date(val)))
    .pipe(
      z.date({
        required_error: m.required(),
      }),
    )
    .optional(),
  name: z.string().min(1, m.required()).max(100),
  description: z.string().optional(),
  saveAsTemplate: z.boolean().optional(),
  // Only to repeat the session once saved; not sent with the event
  repeatEveryWeeks: z.string().optional(),
  repeatUntil: z.string().optional(),
});

// Training event schema
export const trainingEventFormSchema = baseEventFormSchema.extend({
  type: z.literal(EVENT_TYPE.TRAINING),
  sport: z.nativeEnum(SPORT_TYPE, {
    required_error: m.required(),
  }),
  description: z.string(),
  objectives: trainingObjectivesSchema,
  goalDistance: z.number().optional().nullable(),
  goalDuration: z.number().optional().nullable(),
  goalElevationGain: z.number().optional().nullable(),
  goalRpe: z.number().optional().nullable(),
});

// Competition event schema
export const competitionEventFormSchema = baseEventFormSchema.extend({
  type: z.literal(EVENT_TYPE.COMPETITION),
  sport: z.nativeEnum(SPORT_TYPE, {
    required_error: m.required(),
  }),
  description: z.string(),
  goalDistance: z.number().optional().nullable(),
  goalDuration: z.number().optional().nullable(),
  goalElevationGain: z.number().optional().nullable(),
  goalRpe: z.number().optional().nullable(),
  priority: z.nativeEnum(COMPETITION_PRIORITY).optional().nullable(),
  // The API's rules, with messages the athlete reads
  links: z
    .array(
      z.object({
        label: z.string().trim().min(1, m.required()).max(80),
        url: z
          .string()
          .trim()
          .refine(
            (url) => httpsUrlSchema.safeParse(url).success,
            m.competition_link_https(),
          ),
      }),
    )
    .max(MAX_COMPETITION_LINKS)
    .optional(),
  locationName: z
    .string()
    .max(200)
    .optional()
    .nullable()
    .transform((value) =>
      value === undefined ? undefined : value?.trim() || null,
    ),
  // Kept as received, not edited here
  latitude: competitionDetailsSchema.shape.latitude,
  longitude: competitionDetailsSchema.shape.longitude,
  source: competitionDetailsSchema.shape.source,
  externalId: competitionDetailsSchema.shape.externalId,
});

// Note event schema
export const noteEventFormSchema = baseEventFormSchema.extend({
  type: z.literal(EVENT_TYPE.NOTE),
  description: z.string().min(1, m.required()),
});

// Activity event schema
export const activityEventFormSchema = baseEventFormSchema.extend({
  type: z.literal(EVENT_TYPE.ACTIVITY),
  sport: z.nativeEnum(SPORT_TYPE, {
    required_error: m.required(),
  }),
  description: z.string().optional(),
  rpe: z.number().optional().nullable(),
  /** An equipment id, or 'none' */
  equipment: z.string().optional(),
  isRace: z.boolean().optional(),
  // Logging an activity by hand: what a device would have recorded
  duration: z.number().optional().nullable(),
  distance: z.number().optional().nullable(),
  elevationGain: z.number().optional().nullable(),
});

// Discriminated union for all event types
export const eventFormSchema = z.discriminatedUnion('type', [
  trainingEventFormSchema,
  competitionEventFormSchema,
  noteEventFormSchema,
  activityEventFormSchema,
]);

export type EventFormValues = z.infer<typeof eventFormSchema>;

/** The equipment select's value for an activity without equipment */
export const NO_EQUIPMENT = 'none';

/**
 * The select holds strings: turns the activity's equipment into the id the
 * API expects, null to detach it. Leaves other events untouched.
 */
export function withEquipmentId<T extends object>(
  values: T,
): Omit<T, 'equipment'> & { equipmentId?: number | null } {
  if (!('equipment' in values) || values.equipment === undefined) {
    return values;
  }
  const { equipment, ...rest } = values as T & { equipment: string };
  return {
    ...rest,
    equipmentId: equipment === NO_EQUIPMENT ? null : Number(equipment),
  };
}
