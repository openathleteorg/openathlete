import z from 'zod';

/** A coach's reminder to connect a watch reaches an athlete this often at most */
export const CONNECT_REMINDER_EVERY_DAYS = 3;
export const CONNECT_REMINDER_TOO_SOON = 'CONNECT_REMINDER_TOO_SOON';

export const coachAlertSchema = z.discriminatedUnion('type', [
  /** Pain reported in feedback and not resolved */
  z.object({
    type: z.literal('pain'),
    location: z.string(),
    painScore: z.number(),
  }),
  /** No activity for a while; days is null when there was never any */
  z.object({ type: z.literal('inactive'), days: z.number().nullable() }),
  /**
   * No watch connected and no activity yet: the coach can remind the athlete,
   * and remindedAt is when they last did
   */
  z.object({
    type: z.literal('not_connected'),
    remindedAt: z.string().nullable(),
  }),
  /** A metric left the athlete's own norm (automatic alerts) */
  z.object({
    type: z.literal('baseline'),
    /** A metric type, or custom:<id> */
    metricKey: z.string(),
    kind: z.string(),
    level: z.enum(['watch', 'alert']),
    current: z.number().nullable(),
    low: z.number().nullable(),
    high: z.number().nullable(),
    unit: z.string(),
    /** First day of the episode (YYYY-MM-DD) */
    since: z.string().nullable(),
    /** A custom measurement's name */
    label: z.string().optional(),
  }),
  /** A metric the coach watches went past the bounds they set */
  z.object({
    type: z.literal('threshold'),
    metricType: z.string(),
    value: z.number(),
    min: z.number().nullable(),
    max: z.number().nullable(),
    /** The day of the value (YYYY-MM-DD) */
    date: z.string(),
  }),
]);

export const readinessSignalSchema = z.object({
  kind: z.enum([
    'hrv',
    'hr_rest',
    'sleep',
    'hooper',
    'weight',
    'custom',
    'pain',
    'form',
    'questionnaire_missing',
  ]),
  level: z.enum(['usual', 'watch', 'alert']),
  since: z.string().nullable(),
  current: z.number().nullable(),
  low: z.number().nullable(),
  high: z.number().nullable(),
  unit: z.string(),
  metricType: z.string().optional(),
  customMetricId: z.number().optional(),
  label: z.string().optional(),
  /** The coach marked it seen: shown faded, left out of the counts */
  acknowledged: z.boolean().default(false),
  /** Last 14 days, for the mini chart */
  recent: z.array(z.object({ day: z.string(), value: z.number() })).default([]),
});
export type ReadinessSignalDto = z.infer<typeof readinessSignalSchema>;

export const readinessDtoSchema = z.object({
  level: z.enum(['ok', 'watch', 'alert', 'unknown']),
  signals: z.array(readinessSignalSchema),
  building: z.array(
    z.object({
      kind: readinessSignalSchema.shape.kind,
      metricType: z.string().optional(),
      customMetricId: z.number().optional(),
      label: z.string().optional(),
      have: z.number(),
      need: z.number(),
    }),
  ),
  /** The newest day a followed metric was read, and where it came from */
  latestDay: z.string().nullable(),
  latestSource: z.string().nullable(),
  /** Whether a device sends data, and the coach planned a Hooper */
  hasDevice: z.boolean(),
  hasHooper: z.boolean(),
});
export type ReadinessDto = z.infer<typeof readinessDtoSchema>;

/** What a coach without the readiness tool gets instead */
export const lockedReadinessSchema = z.object({ locked: z.literal(true) });

/**
 * Daily metrics the dashboard can show as columns: recovery and body
 * composition, the latest value of the last days.
 */
export const DASHBOARD_METRIC_TYPES = [
  'HRV_LAST_NIGHT_AVG',
  'SLEEP_DURATION',
  'SLEEP_SCORE',
  'HR_REST',
  'WEIGHT',
] as const;
export type DashboardMetricType = (typeof DASHBOARD_METRIC_TYPES)[number];

const periodTotalsSchema = z.object({
  plannedSessions: z.number(),
  completedSessions: z.number(),
  completedTime: z.number(),
  completedDistance: z.number(),
});
export type CoachPeriodTotalsDto = z.infer<typeof periodTotalsSchema>;

export type CoachAlertDto = z.infer<typeof coachAlertSchema>;

export const coachDashboardAthleteRowSchema = z.object({
  athleteId: z.number(),
  /** For the Supporter badge; null for an athlete without an account */
  userId: z.number().nullable().optional(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  email: z.string().email().nullable(),
  /** The demo athlete the coach added to try the dashboard */
  demo: z.boolean(),
  /** Joined this coach in the last two days: time to plan a first session */
  isNew: z.boolean().optional(),
  start: z.string(),
  end: z.string(),
  plannedSessions: z.number(),
  completedSessions: z.number(),
  plannedTime: z.number(),
  completedTime: z.number(),
  completedDistance: z.number(),
  /** Latest activity ever, not only in the period */
  lastActivityAt: z.string().nullable(),
  compliancePercent: z.number(),
  /** Fitness (CTL), fatigue (ATL) and form (TSB) today, from TRIMP */
  form: z
    .object({
      ctl: z.number(),
      atl: z.number(),
      tsb: z.number(),
    })
    .nullable(),
  /** What the coach should look at, the most urgent first */
  alerts: z.array(coachAlertSchema),
  /** Today's state; locked without the tool */
  readiness: z.union([readinessDtoSchema, lockedReadinessSchema]),
  /**
   * Latest values of the coach's custom measurements, by custom:<id>
   */
  customMetrics: z
    .record(z.string(), z.object({ value: z.number(), date: z.string() }))
    .default({}),
  /** Messages from the athlete the coach has not read */
  unreadMessages: z.number(),
  /** Mean RPE of the activities rated in the period, null without any */
  averageRpe: z.number().nullable(),
  /**
   * Latest value of each daily metric of the last days, by metric type: the
   * dashboard's metrics, and those the coach set thresholds on
   */
  metrics: z.record(
    z.string(),
    z.object({ value: z.number(), date: z.string() }),
  ),
  /** The same figures over the period before, when asked for */
  previous: periodTotalsSchema.nullable(),
  /**
   * The coach's questionnaires due over the period (opened by now), how
   * many were answered, and the day of the latest one answered
   */
  questionnaires: z.object({
    due: z.number(),
    answered: z.number(),
    lastAnsweredAt: z.string().nullable(),
  }),
});

export const coachDashboardResponseSchema = z.object({
  period: z.object({ start: z.string(), end: z.string() }),
  athletes: z.array(coachDashboardAthleteRowSchema),
});

export type CoachDashboardAthleteRowDto = z.infer<
  typeof coachDashboardAthleteRowSchema
>;

export type CoachDashboardResponseDto = z.infer<
  typeof coachDashboardResponseSchema
>;

/** The demo athlete a coach without athletes adds from their dashboard */
export const demoAthleteDtoSchema = z.object({ athleteId: z.number().int() });

export type DemoAthleteDto = z.infer<typeof demoAthleteDtoSchema>;

/**
 * Error code of a demo athlete refused where real people go (a club, a
 * group, an invitation): it exists to try one coach's views.
 */
export const DEMO_ATHLETE_NOT_ALLOWED = 'DEMO_ATHLETE_NOT_ALLOWED';

/**
 * Invitations that end the first step of the coach's list on their own;
 * one athlete who joined ends it too
 */
export const GETTING_STARTED_INVITES = 3;

/** The steps of the coach's getting-started list, in order */
export const GETTING_STARTED_STEPS = [
  'invites',
  'workout',
  'week',
  'library',
] as const;
export const gettingStartedStepSchema = z.enum(GETTING_STARTED_STEPS);
export type GettingStartedStep = z.infer<typeof gettingStartedStepSchema>;

export const skipGettingStartedStepSchema = z.object({
  step: gettingStartedStepSchema,
});
export type SkipGettingStartedStepDto = z.infer<
  typeof skipGettingStartedStepSchema
>;

/** The coach's first steps, shown on the dashboard until all are done */
export interface CoachGettingStartedDto {
  /** Athletes invited or linked, demo athlete aside */
  invited: number;
  /** Athletes who joined, demo athlete aside */
  linked: number;
  /** A session the coach planned reached an athlete's watch */
  workoutSent: boolean;
  /** At least three sessions planned in one week for one athlete, demo included */
  weekPlanned: boolean;
  /** An import from another platform finished */
  libraryImported: boolean;
  /** Steps the coach chose to skip: they count as done */
  skipped: GettingStartedStep[];
}

/** One step, done or skipped */
export function gettingStartedStepDone(
  steps: CoachGettingStartedDto,
  step: GettingStartedStep,
): boolean {
  if (steps.skipped.includes(step)) return true;
  switch (step) {
    case 'invites':
      return steps.linked > 0 || steps.invited >= GETTING_STARTED_INVITES;
    case 'workout':
      return steps.workoutSent;
    case 'week':
      return steps.weekPlanned;
    case 'library':
      return steps.libraryImported;
  }
}

/** The four first steps, done or skipped */
export const gettingStartedDone = (steps: CoachGettingStartedDto) =>
  GETTING_STARTED_STEPS.every((step) => gettingStartedStepDone(steps, step));
