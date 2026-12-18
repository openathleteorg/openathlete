import { NotFoundException } from '@nestjs/common';

import { AiInsight } from '@openathlete/database';
import { AiInsightKind, AiTask, Feature } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import {
  COACH_ASSISTANT_MAX_STEPS,
  CoachAssistantBuilder,
  assistantPrincipalUser,
  contextBlock,
  withContext,
} from './coach-assistant.builder';

jest.mock('@mastra/core/tools', () => ({
  createTool: (options: unknown) => options,
}));
jest.mock('@mastra/core/agent', () => ({ Agent: jest.fn() }));
// Jest cannot load Mastra's ESM providers
jest.mock('src/modules/ai', () => ({ AiService: class {} }));
// Its tools pull in the whole core module; readTools is faked below
jest.mock('src/modules/mcp/server/mcp-server.factory', () => ({
  McpServerFactory: class {},
}));
// The agents' index pulls Mastra in; only the spec is needed here
jest.mock('src/mastra/agents', () => ({
  coachAssistantAgent: { id: 'coach-assistant', name: 'x', instructions: '' },
}));

const COACH: AuthUser = {
  userId: 1,
  email: 'coach@example.com',
  athlete: { athleteId: 10 },
  coachAthletes: [{ athleteId: 20 }, { athleteId: 30 }],
  clubMemberships: [{ clubId: 5, role: 'OWNER' }],
};

function setup({
  athletes = {
    10: { athleteId: 10, userId: 1 },
    20: { athleteId: 20, userId: 2 },
    40: { athleteId: 40, userId: 4 },
  } as Record<number, { athleteId: number; userId: number }>,
} = {}) {
  const prisma = {
    athlete: {
      findUnique: jest.fn(({ where }: { where: { athleteId: number } }) => {
        const row = athletes[where.athleteId];
        return Promise.resolve(
          row && {
            ...row,
            user: { userId: row.userId, firstName: 'Ana', timeZone: 'UTC' },
          },
        );
      }),
    },
  };
  const ai = {
    generateWithTools: jest.fn().mockResolvedValue('Steady week.'),
  };
  const mcpTools = { readTools: jest.fn().mockReturnValue([]) };
  const builder = new CoachAssistantBuilder(
    prisma as never,
    new CaslAbilityFactory(),
    ai as never,
    mcpTools as never,
  );
  return { builder, ai, mcpTools };
}

const messages = [{ role: 'user' as const, content: 'How was the week?' }];
const model = { task: AiTask.COACH_ASSISTANT } as never;
const insight = (athleteId: number) =>
  ({
    kind: AiInsightKind.COACH_ASSISTANT,
    athleteId,
    input: { messages },
  }) as unknown as AiInsight;

describe('CoachAssistantBuilder', () => {
  it("is the coach's tool, on their own AI, with the athlete's consent", async () => {
    const { builder } = setup();
    expect(builder.coachPays).toBe(true);
    expect(builder.alwaysFresh).toBe(true);
    await expect(builder.subject(COACH, { athleteId: 20 })).resolves.toEqual({
      athleteId: 20,
      subjectKey: 'athlete:20',
      feature: Feature.COACH_ASSISTANT,
      coachOf: 20,
      athleteConsent: true,
    });
    expect(
      builder.input({
        kind: AiInsightKind.COACH_ASSISTANT,
        athleteId: 20,
        messages,
      }),
    ).toEqual({ messages });
  });

  it('answers through the tools of the one athlete', async () => {
    const { builder, ai, mcpTools } = setup();
    await expect(
      builder.generate({
        insight: insight(20),
        user: COACH,
        model,
        language: 'French',
      }),
    ).resolves.toEqual({ answer: 'Steady week.', toolsUsed: [] });
    expect(mcpTools.readTools).toHaveBeenCalledWith({
      user: assistantPrincipalUser(COACH, 20),
      scopes: ['read'],
      grantId: 0,
      client: 'other',
    });
    const [, usedModel, sent, , maxSteps] = ai.generateWithTools.mock.calls[0];
    expect(usedModel).toBe(model);
    expect(maxSteps).toBe(COACH_ASSISTANT_MAX_STEPS);
    expect(sent[0].content).toMatch(/Athlete: Ana/);
    expect(sent[0].content).toMatch(/Language of your answers: French/);
    expect(sent[0].content).toMatch(/How was the week\?$/);
  });

  it.each([
    ['an athlete they do not coach', 40],
    ['their own athlete profile', 10],
    ['an athlete that does not exist', 30],
  ])('does not find %s', async (_label, athleteId) => {
    const { builder } = setup();
    await expect(builder.subject(COACH, { athleteId })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('reads nothing once the coach no longer coaches the athlete', async () => {
    const { builder, ai } = setup();
    const unlinked = { ...COACH, coachAthletes: [] };
    await expect(
      builder.generate({
        insight: insight(20),
        user: unlinked,
        model,
        language: 'French',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(ai.generateWithTools).not.toHaveBeenCalled();
  });
});

describe('assistantPrincipalUser', () => {
  it('sees the one athlete only: not the coach, their others or clubs', () => {
    expect(assistantPrincipalUser(COACH, 20)).toEqual({
      userId: 1,
      email: 'coach@example.com',
      athlete: null,
      coachAthletes: [{ athleteId: 20 }],
      clubMemberships: [],
    });
  });
});

describe('withContext', () => {
  it('puts the context before the first question only', () => {
    const context = contextBlock({
      athleteName: 'Ana',
      today: '2026-12-11',
      timeZone: 'Europe/Paris',
      language: 'English',
    });
    expect(context).toMatch(/Today: 2026-12-11 \(Europe\/Paris\)/);
    expect(context).toMatch(/Language of your answers: English/);
    expect(
      withContext(context, [
        { role: 'user', content: 'A' },
        { role: 'assistant', content: 'B' },
        { role: 'user', content: 'C' },
      ]),
    ).toEqual([
      { role: 'user', content: `${context}\n\nA` },
      { role: 'assistant', content: 'B' },
      { role: 'user', content: 'C' },
    ]);
  });
});
