import { NotFoundException } from '@nestjs/common';

import { AiErrorCode, AiTask } from '@openathlete/shared';

import { AiAthleteConsentRequiredException } from 'src/modules/ai/ai.errors';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import {
  COACH_ASSISTANT_MAX_STEPS,
  CoachAssistantService,
  assistantPrincipalUser,
  contextBlock,
  withContext,
} from './coach-assistant.service';

jest.mock('@mastra/core/tools', () => ({
  createTool: (options: unknown) => options,
}));
jest.mock('@mastra/core/agent', () => ({ Agent: jest.fn() }));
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
  athleteConsent = true,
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
            user: { firstName: 'Ana', lastName: 'Lopez', timeZone: 'UTC' },
          },
        );
      }),
    },
    user: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ language: 'FR' }),
    },
  };
  const model = { task: AiTask.COACH_ASSISTANT };
  const resolver = {
    resolveForUser: jest.fn().mockResolvedValue(model),
    hasDataSharingConsent: jest.fn().mockResolvedValue(athleteConsent),
  };
  const ai = {
    generateWithTools: jest.fn().mockResolvedValue('Steady week.'),
  };
  const mcpTools = { readTools: jest.fn().mockReturnValue([]) };
  const service = new CoachAssistantService(
    prisma as never,
    new CaslAbilityFactory(),
    resolver as never,
    ai as never,
    mcpTools as never,
  );
  return { service, prisma, resolver, ai, mcpTools, model };
}

const ask = (athleteId: number) => ({
  athleteId,
  messages: [{ role: 'user' as const, content: 'How was the week?' }],
});

describe('CoachAssistantService', () => {
  it("answers about a coached athlete on the coach's own AI", async () => {
    const { service, resolver, ai, mcpTools, model } = setup();
    await expect(service.ask(COACH, ask(20))).resolves.toEqual({
      answer: 'Steady week.',
      toolsUsed: [],
    });
    // Never the athlete's allowance: the assistant is the coach's tool
    expect(resolver.resolveForUser).toHaveBeenCalledWith(
      AiTask.COACH_ASSISTANT,
      1,
    );
    expect(resolver.hasDataSharingConsent).toHaveBeenCalledWith(2);
    expect(mcpTools.readTools).toHaveBeenCalledWith({
      user: assistantPrincipalUser(COACH, 20),
      scopes: ['read'],
      grantId: 0,
      client: 'other',
    });
    const [, usedModel, messages, , maxSteps] =
      ai.generateWithTools.mock.calls[0];
    expect(usedModel).toBe(model);
    expect(maxSteps).toBe(COACH_ASSISTANT_MAX_STEPS);
    expect(messages[0].content).toMatch(/Athlete: Ana Lopez/);
    expect(messages[0].content).toMatch(/Language of your answers: French/);
    expect(messages[0].content).toMatch(/How was the week\?$/);
  });

  it.each([
    ['an athlete they do not coach', 40],
    ['their own athlete profile', 10],
    ['an athlete that does not exist', 30],
  ])('refuses %s before any AI call', async (_label, athleteId) => {
    const { service, resolver, ai } = setup();
    await expect(service.ask(COACH, ask(athleteId))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(resolver.resolveForUser).not.toHaveBeenCalled();
    expect(ai.generateWithTools).not.toHaveBeenCalled();
  });

  it('refuses when the athlete did not allow their data to go to AI', async () => {
    const { service, ai } = setup({ athleteConsent: false });
    const failure = service.ask(COACH, ask(20));
    await expect(failure).rejects.toBeInstanceOf(
      AiAthleteConsentRequiredException,
    );
    await expect(failure).rejects.toMatchObject({
      response: { code: AiErrorCode.ATHLETE_CONSENT_REQUIRED },
    });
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
      language: 'XX',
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
