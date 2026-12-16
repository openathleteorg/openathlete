import { AiInsightKind, requestAiInsightDtoSchema } from '@openathlete/shared';

import { PlanImportBuilder } from '../insights/builders/plan-import.builder';
import { type InsightRun } from '../insights/insight-builder';
import { EventGenerationService } from './event-generation.service';

jest.mock('src/modules/ai', () => ({
  AiService: class {},
  AiModelResolverService: class {},
}));

describe('training output language', () => {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(null) },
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
  const context = { zones: [], zoneIdMap: new Map(), text: 'Athlete context' };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(generation, 'athleteContext').mockResolvedValue(context);
  });

  it('passes Spanish as the default while keeping an explicit language request', async () => {
    generateObject.mockResolvedValue({ name: 'Easy ride', sport: 'CYCLING' });
    const request = 'Dame una salida suave con instrucciones en inglés.';

    await generation.generateTrainingEvent(request, 1, 2, 'es');

    const [agent, , prompt] = generateObject.mock.calls[0];
    expect(prompt).toContain('Default output language: Spanish.');
    expect(prompt).toContain(request);
    expect(agent.instructions).toContain(
      'If the user explicitly requests an output language, use it.',
    );
  });

  it('retains the prompt language policy for clients that omit the locale', async () => {
    generateObject.mockResolvedValue({ name: 'Easy ride', sport: 'CYCLING' });

    await generation.generateTrainingEvent('Easy cycling', 1, 2);

    expect(generateObject.mock.calls[0][2]).not.toContain(
      'Default output language:',
    );
  });

  it.each([
    { text: 'Ride easy for 45 minutes' },
    { image: 'data:image/png;base64,AA==' },
  ])('uses the locale carried by a queued plan import', async (source) => {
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
        locale: 'es',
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
      'Default output language: Spanish.',
    );
    if (source.image) expect(prompt.image).toBe(source.image);
    if (source.text) expect(prompt).toContain(source.text);
    expect(agent.instructions).toContain(
      'Preserve names and instructions quoted from the plan in their original language.',
    );
  });
});
