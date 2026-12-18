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
 * The conversation of a coach's question: the app keeps it and sends all of
 * it with each turn, its last message being the question.
 */
export const coachAssistantMessagesSchema = z
  .array(coachAssistantMessageSchema)
  .min(1)
  .max(COACH_ASSISTANT_MAX_MESSAGES)
  .refine(
    (messages) => messages[messages.length - 1]?.role === 'user',
    'The last message is the question',
  );

/** The assistant's answer, kept as the result of a COACH_ASSISTANT insight */
export const coachAssistantResultSchema = z.object({
  answer: z.string().min(1),
  /** The data tools the answer read, in order, so the coach sees its sources */
  toolsUsed: z.array(z.string()),
});

export type CoachAssistantResult = z.infer<typeof coachAssistantResultSchema>;
