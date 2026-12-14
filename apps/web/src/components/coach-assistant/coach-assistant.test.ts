import { describe, expect, it } from 'vitest';

import {
  COACH_ASSISTANT_ANSWER_MAX,
  COACH_ASSISTANT_MAX_MESSAGES,
  coachAssistantMessagesSchema,
} from '@openathlete/shared';

import {
  AssistantTurn,
  answerSources,
  athleteName,
  canAskMore,
  conversationWith,
} from './coach-assistant';

describe('answerSources', () => {
  it('names each kind of data once, in the order it was read', () => {
    expect(
      answerSources([
        'get_athlete_context',
        'get_calendar',
        'get_session',
        'get_training_load',
      ]),
    ).toEqual(['profile', 'calendar', 'training load']);
  });

  it('skips tools it does not know', () => {
    expect(answerSources(['get_something_new', 'get_metrics'])).toEqual([
      'metrics',
    ]);
  });
});

describe('conversationWith', () => {
  it('sends the conversation and the new question, without the sources', () => {
    const turns: AssistantTurn[] = [
      { role: 'user', content: 'How was the week?' },
      { role: 'assistant', content: 'Steady.', toolsUsed: ['get_calendar'] },
    ];
    const messages = conversationWith(turns, 'And the load?');
    expect(messages).toEqual([
      { role: 'user', content: 'How was the week?' },
      { role: 'assistant', content: 'Steady.' },
      { role: 'user', content: 'And the load?' },
    ]);
    expect(coachAssistantMessagesSchema.safeParse(messages).success).toBe(true);
  });

  it('cuts an answer longer than the API takes back', () => {
    const long = 'a'.repeat(COACH_ASSISTANT_ANSWER_MAX + 10);
    const [answer] = conversationWith(
      [{ role: 'assistant', content: long }],
      'Next?',
    );
    expect(answer.content).toHaveLength(COACH_ASSISTANT_ANSWER_MAX);
  });
});

describe('canAskMore', () => {
  it('stops before the conversation would exceed what the API takes', () => {
    const turns = (count: number): AssistantTurn[] =>
      Array.from({ length: count }, (_, index) => ({
        role: index % 2 ? 'assistant' : 'user',
        content: 'x',
      }));
    expect(canAskMore(turns(COACH_ASSISTANT_MAX_MESSAGES - 1))).toBe(true);
    expect(canAskMore(turns(COACH_ASSISTANT_MAX_MESSAGES))).toBe(false);
  });
});

describe('athleteName', () => {
  it('names the athlete, or "this athlete" until they are known', () => {
    expect(athleteName({ user: { firstName: 'Ana', lastName: 'Lopez' } })).toBe(
      'Ana Lopez',
    );
    expect(athleteName(undefined)).toBe('this athlete');
    expect(athleteName({ user: { firstName: '', lastName: null } })).toBe(
      'this athlete',
    );
  });
});
