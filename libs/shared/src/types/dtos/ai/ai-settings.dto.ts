import { z } from 'zod';

/** AI features a model can be chosen for (mirrors the AiTask Prisma enum). */
export enum AiTask {
  DEFAULT = 'DEFAULT',
  EVENT_GENERATION = 'EVENT_GENERATION',
  EVENT_MODIFICATION = 'EVENT_MODIFICATION',
  POST_ACTIVITY_QUESTIONS = 'POST_ACTIVITY_QUESTIONS',
  FEEDBACK_EXTRACTION = 'FEEDBACK_EXTRACTION',
  TRAINING_LOAD_ESTIMATION = 'TRAINING_LOAD_ESTIMATION',
  ACTIVITY_SUMMARY = 'ACTIVITY_SUMMARY',
  /** Weekly review, session explanation, athlete digest */
  TRAINING_INSIGHTS = 'TRAINING_INSIGHTS',
  /** Sessions read from a pasted text or a screenshot (needs vision) */
  PLAN_IMPORT = 'PLAN_IMPORT',
  /** Reply drafts and note suggestions for coaches */
  COACH_WRITING = 'COACH_WRITING',
  /** A coach's questions about an athlete, answered from read-only tools */
  COACH_ASSISTANT = 'COACH_ASSISTANT',
}

/** Every task an AI feature runs, i.e. all of them but DEFAULT. */
export const AI_FEATURE_TASKS = [
  AiTask.EVENT_GENERATION,
  AiTask.EVENT_MODIFICATION,
  AiTask.POST_ACTIVITY_QUESTIONS,
  AiTask.FEEDBACK_EXTRACTION,
  AiTask.TRAINING_LOAD_ESTIMATION,
  AiTask.ACTIVITY_SUMMARY,
  AiTask.TRAINING_INSIGHTS,
  AiTask.PLAN_IMPORT,
  AiTask.COACH_WRITING,
  AiTask.COACH_ASSISTANT,
] as const;
export type AiFeatureTask = (typeof AI_FEATURE_TASKS)[number];

/** Provider id of an OpenAI-compatible endpoint the user gives the URL of. */
export const CUSTOM_AI_PROVIDER = 'custom';

/** Error codes the API returns in `code` for AI failures. */
export enum AiErrorCode {
  /** No key of the user's and no hosted AI for this feature */
  NOT_CONFIGURED = 'AI_NOT_CONFIGURED',
  /** The provider rejected the key */
  CREDENTIAL_REJECTED = 'AI_CREDENTIAL_REJECTED',
  /** Quota exhausted or rate limited at the provider */
  QUOTA_EXCEEDED = 'AI_QUOTA_EXCEEDED',
  /** The weekly allowance on the instance keys is used up */
  HOSTED_QUOTA_EXCEEDED = 'AI_HOSTED_QUOTA_EXCEEDED',
  /** Any other provider failure */
  PROVIDER_ERROR = 'AI_PROVIDER_ERROR',
  /** The model answered, but not with the structure the feature needs */
  INVALID_OUTPUT = 'AI_INVALID_OUTPUT',
  /** The user has not allowed their data to be sent to AI providers */
  CONSENT_REQUIRED = 'AI_CONSENT_REQUIRED',
}

export const aiProviderModelSchema = z.object({
  id: z.string(),
  /** false when the registry knows the model lacks native JSON output */
  structuredOutput: z.boolean().optional(),
});

export const aiProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  docUrl: z.string().nullable(),
  /** Featured providers are listed first in the settings */
  featured: z.boolean(),
  /** The user must give the endpoint URL (custom OpenAI-compatible) */
  requiresBaseUrl: z.boolean(),
  /** Local servers such as Ollama or LM Studio may run without a key */
  apiKeyOptional: z.boolean(),
  models: z.array(aiProviderModelSchema),
});
export type AiProvider = z.infer<typeof aiProviderSchema>;

/** Bounds what one key can send; enough for gateways that ask for a few. */
export const MAX_AI_CREDENTIAL_HEADERS = 20;

/** Headers the API sets itself: a key must not override them. */
const RESERVED_AI_CREDENTIAL_HEADERS = new Set([
  'api-key',
  'authorization',
  'connection',
  'content-encoding',
  'content-length',
  'content-type',
  'cookie',
  'expect',
  'host',
  'keep-alive',
  'proxy-authorization',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-api-key',
  'x-goog-api-key',
]);

const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * Header values must stay on one line and be printable ASCII: fetch refuses
 * anything above 0xFF, which would break every call made with the key.
 */
const HEADER_VALUE_PATTERN = /^[\t\x20-\x7e]*$/;

/**
 * Extra HTTP headers sent with every request made with a key, for gateways
 * that require one (OpenCode Go's x-opencode-session, for example).
 */
export const aiCredentialHeadersSchema = z
  .record(
    z
      .string()
      .min(1)
      .max(100)
      .regex(HEADER_NAME_PATTERN, 'Invalid header name'),
    z.string().max(2000).regex(HEADER_VALUE_PATTERN, 'Invalid header value'),
  )
  .superRefine((headers, context) => {
    const names = Object.keys(headers);
    if (names.length > MAX_AI_CREDENTIAL_HEADERS) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `At most ${MAX_AI_CREDENTIAL_HEADERS} custom headers`,
      });
    }
    const seen = new Set<string>();
    for (const name of names) {
      const normalized = name.toLowerCase();
      if (RESERVED_AI_CREDENTIAL_HEADERS.has(normalized)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `The ${name} header cannot be overridden`,
          path: [name],
        });
      }
      if (seen.has(normalized)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate header ${name}`,
          path: [name],
        });
      }
      seen.add(normalized);
    }
  });
export type AiCredentialHeaders = z.infer<typeof aiCredentialHeadersSchema>;

export const createAiCredentialDtoSchema = z
  .object({
    provider: z.string().trim().min(1).max(100),
    label: z.string().trim().max(100).optional(),
    apiKey: z.string().trim().max(1000).default(''),
    baseUrl: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine((url) => /^https?:\/\//.test(url), 'Must be an http(s) URL')
      .optional(),
    headers: aiCredentialHeadersSchema.optional(),
  })
  .refine(
    (dto) => dto.provider !== CUSTOM_AI_PROVIDER || Boolean(dto.baseUrl),
    { message: 'A custom endpoint needs its base URL', path: ['baseUrl'] },
  );
export type CreateAiCredentialDto = z.infer<typeof createAiCredentialDtoSchema>;

export interface AiCredentialDto {
  aiCredentialId: number;
  provider: string;
  label: string;
  /** Last characters of the key; the key itself is never sent back */
  apiKeyHint: string;
  baseUrl: string | null;
  /** Names only: custom header values are never sent back */
  customHeaderNames: string[];
  lastError: string | null;
  lastErrorAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export const testAiCredentialDtoSchema = z.object({
  modelId: z.string().trim().min(1).max(200),
});
export type TestAiCredentialDto = z.infer<typeof testAiCredentialDtoSchema>;

export interface TestAiCredentialResponseDto {
  ok: boolean;
  code?: AiErrorCode;
  message?: string;
}

export const aiModelPreferenceSchema = z.object({
  task: z.nativeEnum(AiTask),
  aiCredentialId: z.number().int().positive(),
  modelId: z.string().trim().min(1).max(200),
});
export type AiModelPreferenceDto = z.infer<typeof aiModelPreferenceSchema>;

/** Replaces all of the user's model choices; tasks left out use DEFAULT. */
export const updateAiModelPreferencesDtoSchema = z.object({
  preferences: z
    .array(aiModelPreferenceSchema)
    .max(Object.keys(AiTask).length)
    .refine(
      (list) => new Set(list.map((item) => item.task)).size === list.length,
      'Each task can only be set once',
    ),
});
export type UpdateAiModelPreferencesDto = z.infer<
  typeof updateAiModelPreferencesDtoSchema
>;

/** Room for a few paragraphs; the user's own key pays for every token. */
export const AI_CUSTOM_INSTRUCTIONS_MAX_LENGTH = 4000;

/**
 * Features the user can write instructions for. Workout editing has none of
 * its own: it follows workout generation's, so a workout is built the same
 * way whether it is created or changed.
 *
 * Feedback extraction and load estimation take none: they record injuries,
 * effort and TRIMP that a coach relies on, so they stay the same for everyone.
 */
export const AI_INSTRUCTION_TASKS = [
  AiTask.EVENT_GENERATION,
  AiTask.POST_ACTIVITY_QUESTIONS,
  AiTask.ACTIVITY_SUMMARY,
  AiTask.COACH_WRITING,
] as const;
export type AiInstructionTask = (typeof AI_INSTRUCTION_TASKS)[number];

/** Whose instructions a feature follows, if it takes any. */
export function instructionTaskFor(
  task: AiFeatureTask,
): AiInstructionTask | null {
  const followed =
    task === AiTask.EVENT_MODIFICATION ? AiTask.EVENT_GENERATION : task;
  return (AI_INSTRUCTION_TASKS as readonly AiTask[]).includes(followed)
    ? (followed as AiInstructionTask)
    : null;
}

/** The features following the instructions of an instruction task. */
export function tasksFollowingInstructions(
  task: AiInstructionTask,
): AiFeatureTask[] {
  return AI_FEATURE_TASKS.filter((item) => instructionTaskFor(item) === task);
}

/**
 * What the user wants a feature to do their way. Only applies when the
 * feature runs on one of their own keys.
 */
export const aiCustomInstructionSchema = z.object({
  task: z.enum(AI_INSTRUCTION_TASKS),
  instructions: z.string().trim().max(AI_CUSTOM_INSTRUCTIONS_MAX_LENGTH),
});
export type AiCustomInstructionDto = z.infer<typeof aiCustomInstructionSchema>;

/** Replaces all of the user's instructions; blank ones are removed. */
export const updateAiCustomInstructionsDtoSchema = z.object({
  instructions: z
    .array(aiCustomInstructionSchema)
    .max(AI_INSTRUCTION_TASKS.length)
    .refine(
      (list) => new Set(list.map((item) => item.task)).size === list.length,
      'Each task can only be set once',
    ),
});
export type UpdateAiCustomInstructionsDto = z.infer<
  typeof updateAiCustomInstructionsDtoSchema
>;

export type AiAccessSource = 'own_key' | 'hosted';

export interface AiTaskAccessDto {
  available: boolean;
  source: AiAccessSource | null;
  /** Provider and model that would run, when available */
  provider: string | null;
  modelId: string | null;
}

/**
 * The user's AI use this week. What the instance keys cost, in tokens or
 * money, stays on the server: only the share of the allowance is told.
 */
export interface AiUsageDto {
  /** On the user's own keys, billed to them by their provider */
  ownKeyTokens: number;
  /** Share of the weekly allowance used, from 0 to 1; null when unlimited */
  hostedBudgetUsed: number | null;
  /** Next Monday 00:00 in the user's time zone, when the allowance refills */
  resetsAt: string;
}

/** Share of the allowance from which the app warns that it runs low. */
export const AI_ALLOWANCE_WARNING_SHARE = 0.8;

export interface AiAccessDto {
  tasks: Record<AiFeatureTask, AiTaskAccessDto>;
  /** The user's plan or the instance gives access to the instance keys */
  hostedAccess: boolean;
  /** Subscribing would give access to the instance keys */
  upgradeUnlocksHosted: boolean;
  /** Custom OpenAI-compatible endpoints can be added on this instance */
  customEndpointsAllowed: boolean;
  /** The weekly allowance on the instance keys is used up */
  hostedQuotaExhausted: boolean;
  usage: AiUsageDto;
  /**
   * The user allowed their data to be sent to the AI providers above. No AI
   * runs on their data without it; `tasks` say what would run once allowed.
   */
  dataSharingConsent: boolean;
  /**
   * With an athlete: whether that athlete allowed it, which background
   * features on their activities need. Null without an athlete.
   */
  athleteDataSharingConsent: boolean | null;
  /** Provider transcribing voice notes, when the instance offers it */
  transcriptionProvider: string | null;
}
