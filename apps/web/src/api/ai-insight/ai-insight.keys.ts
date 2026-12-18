import { LookupAiInsightQuery } from '@openathlete/shared';

export const aiInsightKeys = {
  all: ['ai-insight'] as const,
  subject: ({ kind, athleteId, eventId, week }: LookupAiInsightQuery) =>
    [
      ...aiInsightKeys.all,
      kind,
      athleteId ?? null,
      eventId ?? null,
      week ?? null,
    ] as const,
};
