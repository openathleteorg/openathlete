import { z } from 'zod';

import { isTimeZone } from '../../../utils/date';
import { Feature } from '../../features';
import { coachAssistantMessagesSchema } from '../agent/coach-assistant.dto';
import { AiTask } from './ai-settings.dto';

/**
 * What the AI writes on request and the app shows once it is ready: a
 * review, an explanation, a draft. Each is generated in a background job
 * and kept, so leaving the screen never loses it.
 */
export enum AiInsightKind {
  /** The athlete's week: plan against done, load, feelings, what's next */
  WEEKLY_REVIEW = 'WEEKLY_REVIEW',
  /** Why a planned session exists and how to run it */
  SESSION_EXPLANATION = 'SESSION_EXPLANATION',
  /** What happened for an athlete since the coach last looked */
  ATHLETE_DIGEST = 'ATHLETE_DIGEST',
  /** A reply the coach may edit and send to an athlete's session feedback */
  REPLY_DRAFT = 'REPLY_DRAFT',
  /** Things worth keeping in the coach's notes about an athlete */
  NOTE_SUGGESTIONS = 'NOTE_SUGGESTIONS',
  /** Sessions read from a pasted text or a screenshot of a plan */
  PLAN_IMPORT = 'PLAN_IMPORT',
  /** A coach's question about an athlete, answered from read-only tools */
  COACH_ASSISTANT = 'COACH_ASSISTANT',
}

export enum AiInsightStatus {
  PENDING = 'PENDING',
  READY = 'READY',
  FAILED = 'FAILED',
}

/** Failures of an insight that are not the AI provider's (see AiErrorCode) */
export enum AiInsightErrorCode {
  /** The athlete has not allowed their data to be sent to AI providers */
  ATHLETE_CONSENT_REQUIRED = 'AI_ATHLETE_CONSENT_REQUIRED',
  /** Nothing to read: no session, no message, an empty week */
  NOTHING_TO_READ = 'AI_NOTHING_TO_READ',
  /** The job never finished (worker restarted): ask again */
  TIMED_OUT = 'AI_INSIGHT_TIMED_OUT',
  UNKNOWN = 'AI_INSIGHT_FAILED',
}

/** The model setting each kind runs on (Settings > AI) */
export const AI_INSIGHT_TASKS = {
  [AiInsightKind.WEEKLY_REVIEW]: AiTask.TRAINING_INSIGHTS,
  [AiInsightKind.SESSION_EXPLANATION]: AiTask.TRAINING_INSIGHTS,
  [AiInsightKind.ATHLETE_DIGEST]: AiTask.TRAINING_INSIGHTS,
  [AiInsightKind.REPLY_DRAFT]: AiTask.COACH_WRITING,
  [AiInsightKind.NOTE_SUGGESTIONS]: AiTask.COACH_WRITING,
  [AiInsightKind.PLAN_IMPORT]: AiTask.PLAN_IMPORT,
  [AiInsightKind.COACH_ASSISTANT]: AiTask.COACH_ASSISTANT,
} as const satisfies Record<AiInsightKind, AiTask>;

/**
 * The right each kind needs. A plan imported for an athlete one coaches is
 * the coach tool; into one's own calendar, the athlete's feature.
 */
export function aiInsightFeature(
  kind: AiInsightKind,
  { forCoachedAthlete = false }: { forCoachedAthlete?: boolean } = {},
): Feature {
  switch (kind) {
    case AiInsightKind.WEEKLY_REVIEW:
      return Feature.AI_WEEKLY_REVIEW;
    case AiInsightKind.SESSION_EXPLANATION:
      return Feature.AI_SESSION_EXPLANATION;
    case AiInsightKind.ATHLETE_DIGEST:
      return Feature.AI_ATHLETE_DIGEST;
    case AiInsightKind.REPLY_DRAFT:
      return Feature.AI_REPLY_DRAFT;
    case AiInsightKind.NOTE_SUGGESTIONS:
      return Feature.AI_NOTE_SUGGESTIONS;
    case AiInsightKind.PLAN_IMPORT:
      return forCoachedAthlete
        ? Feature.AI_COACH_PLAN_PASTE
        : Feature.AI_PLAN_IMPORT;
    case AiInsightKind.COACH_ASSISTANT:
      return Feature.COACH_ASSISTANT;
  }
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export const weeklyReviewSchema = z.object({
  /** One sentence: how the week went */
  headline: z.string().min(1).max(240),
  /** Two to four findings, each with its figures */
  points: z.array(z.string().min(1).max(300)).max(4),
  /** What to watch next week, or null when nothing calls for it */
  focus: z.string().max(300).nullable(),
});
export type WeeklyReview = z.infer<typeof weeklyReviewSchema>;

export const sessionExplanationSchema = z.object({
  /** What the session trains and why it sits there in the week */
  purpose: z.string().min(1).max(600),
  /** What it should feel like when it is run right */
  feel: z.string().min(1).max(400),
  /** The mistakes that spoil it */
  pitfalls: z.array(z.string().min(1).max(240)).max(3),
  /** One practical tip (fuel, warm-up, terrain), or null */
  tip: z.string().max(240).nullable(),
});
export type SessionExplanation = z.infer<typeof sessionExplanationSchema>;

export const athleteDigestSchema = z.object({
  headline: z.string().min(1).max(240),
  /** What went well */
  highlights: z.array(z.string().min(1).max(280)).max(4),
  /** What deserves the coach's attention: pain, fatigue, missed sessions */
  watch: z.array(z.string().min(1).max(280)).max(4),
  /** What the coach could do now: answer, adapt, ask */
  actions: z.array(z.string().min(1).max(240)).max(3),
});
export type AthleteDigest = z.infer<typeof athleteDigestSchema>;

/** The digest as the app gets it, with the period the server read */
export const athleteDigestResultSchema = athleteDigestSchema.extend({
  since: z.string().datetime(),
  until: z.string().datetime(),
});
export type AthleteDigestResult = z.infer<typeof athleteDigestResultSchema>;

export const replyDraftSchema = z.object({
  draft: z.string().min(1).max(1200),
});
export type ReplyDraft = z.infer<typeof replyDraftSchema>;

export const noteSuggestionsSchema = z.object({
  notes: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        content: z.string().min(1).max(400),
      }),
    )
    .max(3),
});
export type NoteSuggestions = z.infer<typeof noteSuggestionsSchema>;

/** Sessions of an imported plan a single request may hold */
export const PLAN_IMPORT_MAX_SESSIONS = 21;

/**
 * An imported plan as the app gets it: sessions ready for the create
 * endpoint (CreateEventDto with ISO dates), for the user to check first.
 */
export const planImportResultSchema = z.object({
  sessions: z.array(z.record(z.unknown())).max(PLAN_IMPORT_MAX_SESSIONS),
  /** What the AI could not read or had to guess, in the user's language */
  remarks: z.array(z.string().max(240)).max(5),
});
export type PlanImportResult = z.infer<typeof planImportResultSchema>;

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * A downscaled photo or screenshot, as a data URL. The API reads JSON
 * bodies up to 1 MB: the app shrinks the picture until it fits.
 */
export const PLAN_IMPORT_MAX_IMAGE_CHARS = 900_000;
const imageDataUrl = z
  .string()
  .max(PLAN_IMPORT_MAX_IMAGE_CHARS)
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'An image');

export const PLAN_IMPORT_MAX_TEXT = 6000;

const refresh = z
  .boolean()
  .optional()
  .describe('Generate again even when a result is kept');

export const requestAiInsightDtoSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal(AiInsightKind.WEEKLY_REVIEW),
      /** Monday of the week; default: the week that just ended or is ending */
      week: day.optional(),
      refresh,
    }),
    z.object({
      kind: z.literal(AiInsightKind.SESSION_EXPLANATION),
      eventId: z.number().int().positive(),
      refresh,
    }),
    z.object({
      kind: z.literal(AiInsightKind.ATHLETE_DIGEST),
      athleteId: z.number().int().positive(),
      refresh,
    }),
    z.object({
      kind: z.literal(AiInsightKind.REPLY_DRAFT),
      /** The activity the athlete commented or answered questions on */
      eventId: z.number().int().positive(),
      refresh,
    }),
    z.object({
      kind: z.literal(AiInsightKind.NOTE_SUGGESTIONS),
      athleteId: z.number().int().positive(),
      refresh,
    }),
    z.object({
      kind: z.literal(AiInsightKind.PLAN_IMPORT),
      /** Whose calendar; default: the user's own */
      athleteId: z.number().int().positive().optional(),
      text: z.string().trim().max(PLAN_IMPORT_MAX_TEXT).optional(),
      image: imageDataUrl.optional(),
      /** The day the plan starts from when it names none */
      startDate: day,
      timeZone: z.string().refine(isTimeZone, 'Unknown time zone').optional(),
      refresh,
    }),
    z.object({
      kind: z.literal(AiInsightKind.COACH_ASSISTANT),
      athleteId: z.number().int().positive(),
      /** The whole conversation: the server keeps only the last answer */
      messages: coachAssistantMessagesSchema,
      refresh,
    }),
  ])
  // A discriminated union takes plain objects only: checked on the whole
  .refine(
    (value) =>
      value.kind !== AiInsightKind.PLAN_IMPORT ||
      Boolean(value.text || value.image),
    { message: 'A text or an image is required', path: ['text'] },
  );
export type RequestAiInsightDto = z.infer<typeof requestAiInsightDtoSchema>;

/** Finding a kept insight without asking for a new one */
export const lookupAiInsightQuerySchema = z.object({
  kind: z.nativeEnum(AiInsightKind),
  athleteId: z.coerce.number().int().positive().optional(),
  eventId: z.coerce.number().int().positive().optional(),
  week: day.optional(),
});
export type LookupAiInsightQuery = z.infer<typeof lookupAiInsightQuerySchema>;

export const aiInsightDtoSchema = z.object({
  aiInsightId: z.number().int(),
  kind: z.nativeEnum(AiInsightKind),
  status: z.nativeEnum(AiInsightStatus),
  athleteId: z.number().int().nullable(),
  /** The result of the kind (see the schemas above), once READY */
  result: z.unknown().nullable(),
  /** An AiErrorCode or AiInsightErrorCode, once FAILED */
  errorCode: z.string().nullable(),
  /** On the user's own key: which model failed and what it answered */
  errorDetail: z.string().nullable(),
  /** When the result was asked for */
  requestedAt: z.string().datetime(),
});
export type AiInsightDto = z.infer<typeof aiInsightDtoSchema>;

/** A PENDING insight older than this never finished: the app offers a retry */
export const AI_INSIGHT_TIMEOUT_MS = 4 * 60 * 1000;
