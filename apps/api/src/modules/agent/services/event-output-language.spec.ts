import { AiInsightKind, requestAiInsightDtoSchema } from '@openathlete/shared';

import { PlanImportBuilder } from '../insights/builders/plan-import.builder';
import { type InsightRun } from '../insights/insight-builder';
import { EventGenerationService } from './event-generation.service';

jest.mock('src/modules/ai', () => ({
  AiService: class {},
  AiModelResolverService: class {},
}));

describe('training output language', () => {
  const findMany = jest.fn();
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(null) },
    cycle: { findMany },
  } as unknown as ConstructorParameters<typeof EventGenerationService>[0];
  const resolveForUser = jest.fn().mockResolvedValue({});
  const resolver = {
    resolveForUser,
  } as unknown as ConstructorParameters<typeof EventGenerationService>[1];
  const generateObject = jest.fn();
  const ai = {
    generateObject,
  } as unknown as ConstructorParameters<typeof EventGenerationService>[2];
  const generation = new EventGenerationService(prisma, resolver, ai);
  const context = {
    zones: [],
    zoneIdMap: new Map(),
    text: 'Athlete context',
    language: 'Spanish' as string | undefined,
    isOwnAthlete: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(generation, 'athleteContext').mockResolvedValue(context);
  });

  it('prefers the athlete language while keeping an explicit language request', async () => {
    generateObject.mockResolvedValue({ name: 'Easy ride', sport: 'CYCLING' });
    const request = 'Dame una salida suave con instrucciones en inglés.';

    await generation.generateTrainingEvent(request, 1, 2, 'en');

    const [agent, , prompt] = generateObject.mock.calls[0];
    expect(prompt).toContain('Default output language: Spanish.');
    expect(prompt).toContain(request);
    expect(agent.instructions).toContain(
      'If the user explicitly requests an output language, use it.',
    );
  });

  it('names the sports every period of that day leaves possible', async () => {
    generateObject.mockResolvedValue({ name: 'Easy run', sport: 'RUNNING' });
    const promptWith = async (...allowed: string[][]) => {
      findMany.mockResolvedValue(
        allowed.map((allowedSports) => ({ kind: 'TRAVEL', allowedSports })),
      );
      const day = new Date('2026-12-06T11:00:00Z');
      await generation.generateTrainingEvent('Easy', 1, 2, 'en', day);
      return generateObject.mock.lastCall?.[2] as string;
    };

    expect(await promptWith(['RUNNING', 'STRENGTH'])).toContain(
      'POSSIBLE SPORTS THAT DAY: RUNNING, STRENGTH.',
    );
    expect(
      await promptWith(['RUNNING', 'STRENGTH'], ['STRENGTH', 'SWIMMING']),
    ).toContain('POSSIBLE SPORTS THAT DAY: STRENGTH.');
    // No period, or a full time off: the form warns about the latter
    expect(await promptWith()).not.toContain('POSSIBLE SPORTS');
    expect(await promptWith([])).not.toContain('POSSIBLE SPORTS');
  });

  it('uses the account language for clients that omit the locale', async () => {
    generateObject.mockResolvedValue({ name: 'Easy ride', sport: 'CYCLING' });

    await generation.generateTrainingEvent('Easy cycling', 1, 2);

    expect(generateObject.mock.calls[0][2]).toContain(
      'Default output language: Spanish.',
    );
  });

  it.each([
    ['ja', 'Japanese'],
    ['zh-Hant', 'Traditional Chinese'],
    ['zh-Hans', 'Simplified Chinese'],
  ] as const)('answers a %s interface in %s', async (locale, expected) => {
    generateObject.mockResolvedValue({ name: 'Easy ride', sport: 'CYCLING' });
    jest.spyOn(generation, 'athleteContext').mockResolvedValue({
      ...context,
      language: 'English',
    });

    await generation.generateTrainingEvent('Easy cycling', 1, 2, locale);

    expect(generateObject.mock.calls[0][2]).toContain(
      `Default output language: ${expected}.`,
    );
  });

  it('keeps the coached athlete’s language when the coach uses Japanese', async () => {
    generateObject.mockResolvedValue({ name: 'Easy ride', sport: 'CYCLING' });
    jest.spyOn(generation, 'athleteContext').mockResolvedValue({
      ...context,
      isOwnAthlete: false,
    });

    await generation.generateTrainingEvent('Easy cycling', 1, 2, 'ja');

    expect(generateObject.mock.calls[0][2]).toContain(
      'Default output language: Spanish.',
    );
  });

  it.each([
    {
      source: { text: 'Ride easy for 45 minutes' },
      athleteLanguage: 'Spanish',
      locale: 'en',
      expected: 'Spanish',
    },
    {
      source: { image: 'data:image/png;base64,AA==' },
      athleteLanguage: 'Spanish',
      locale: 'en',
      expected: 'Spanish',
    },
    {
      source: { text: 'Ride easy for 45 minutes' },
      athleteLanguage: undefined,
      locale: 'en',
      expected: 'English',
    },
    {
      source: { image: 'data:image/png;base64,AA==' },
      athleteLanguage: 'English',
      locale: 'ja',
      expected: 'Japanese',
    },
  ])(
    'uses $expected for a queued plan import',
    async ({ source, athleteLanguage, locale, expected }) => {
      jest.spyOn(generation, 'athleteContext').mockResolvedValue({
        ...context,
        language: athleteLanguage,
      });
      generateObject.mockResolvedValue({ sessions: [], remarks: [] });
      const builder = new PlanImportBuilder(
        prisma,
        {} as ConstructorParameters<typeof PlanImportBuilder>[1],
        generation,
        ai,
      );
      const input = builder.input(
        requestAiInsightDtoSchema.parse({
          kind: AiInsightKind.PLAN_IMPORT,
          locale,
          startDate: '2026-12-16',
          ...source,
        }),
      );
      const run = {
        insight: { athleteId: 1, input },
        user: { userId: 2 },
        model: {},
        language: 'English',
      } as InsightRun;

      await builder.generate(run);

      const [agent, , prompt] = generateObject.mock.calls[0];
      expect(typeof prompt === 'string' ? prompt : prompt.text).toContain(
        `Default output language: ${expected}.`,
      );
      if (source.image) expect(prompt.image).toBe(source.image);
      if (source.text) expect(prompt).toContain(source.text);
      expect(agent.instructions).toContain(
        'Preserve names and instructions quoted from the plan in their original language.',
      );
    },
  );
});
