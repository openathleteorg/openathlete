import { z } from 'zod';

/** Turns of one conversation the app sends back with each question */
export const COACH_ASSISTANT_MAX_MESSAGES = 20;
export const COACH_ASSISTANT_QUESTION_MAX = 2000;
/** Earlier answers come back too, and may be long */
export const COACH_ASSISTANT_ANSWER_MAX = 12000;

export const coachAssistantMessageSchema = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('user'),
    content: z.string().trim().min(1).max(COACH_ASSISTANT_QUESTION_MAX),
  }),
  z.object({
    role: z.literal('assistant'),
    content: z.string().trim().min(1).max(COACH_ASSISTANT_ANSWER_MAX),
  }),
]);

export type CoachAssistantMessage = z.infer<typeof coachAssistantMessageSchema>;

/**
 * A coach's question about one of their athletes. The conversation lives in
 * the app: nothing of it is stored, so all of it comes with each turn.
 */
export const coachAssistantAskDtoSchema = z.object({
  athleteId: z.number().int().positive(),
  messages: z
    .array(coachAssistantMessageSchema)
    .min(1)
    .max(COACH_ASSISTANT_MAX_MESSAGES)
    .refine(
      (messages) => messages[messages.length - 1]?.role === 'user',
      'The last message is the question',
    ),
});

export type CoachAssistantAskDto = z.infer<typeof coachAssistantAskDtoSchema>;

export const coachAssistantAnswerSchema = z.object({
  answer: z.string(),
  /** The data tools the answer read, in order, so the coach sees its sources */
  toolsUsed: z.array(z.string()),
});

export type CoachAssistantAnswer = z.infer<typeof coachAssistantAnswerSchema>;
