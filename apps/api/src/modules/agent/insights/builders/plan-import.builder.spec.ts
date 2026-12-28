import { EVENT_TYPE, SPORT_TYPE } from '@openathlete/shared';

import type { InsightRun } from '../insight-builder';
import {
  PlanImportBuilder,
  planImportOutputSchema,
} from './plan-import.builder';

jest.mock('src/modules/ai', () => ({
  AiService: class {},
  AiModelResolverService: class {},
}));
jest.mock('@garmin/fitsdk', () => ({}));
jest.mock('../../services/event-generation.service', () => ({
  EventGenerationService: class {},
}));

describe('PlanImportBuilder objectives', () => {
  const session = {
    type: EVENT_TYPE.TRAINING,
    name: 'Mountain endurance',
    sport: SPORT_TYPE.CYCLING,
    description: 'Climb at a steady endurance pace',
    goalDuration: 3600,
  };

  it.each([
    ['text', { text: 'Monday: mountain endurance; Tuesday: easy ride' }],
    ['photo', { image: 'data:image/jpeg;base64,synthetic-plan' }],
  ] as const)(
    'preserves objectives in the reviewable sessions from %s',
    async (_source, input) => {
      const generateObject = jest.fn().mockResolvedValue(
        planImportOutputSchema.parse({
          sessions: [
            {
              dayOffset: 0,
              session: { ...session, objectives: ['ENDURANCE', 'CLIMBING'] },
            },
            {
              dayOffset: 1,
              session: { ...session, name: 'Unclassified ride' },
            },
          ],
          remarks: [],
        }),
      );
      const builder = new PlanImportBuilder(
        {
          user: {
            findUnique: jest.fn().mockResolvedValue({ timeZone: 'UTC' }),
          },
        } as never,
        {} as never,
        {
          athleteContext: jest.fn().mockResolvedValue({ text: '' }),
          checkSession: jest.fn((event) => event),
        } as never,
        { generateObject } as never,
      );
      const now = new Date('2026-12-18T08:00:00Z');
      const source: Record<string, string> =
        'image' in input ? { image: input.image } : { text: input.text };
      const result = await builder.generate({
        insight: {
          aiInsightId: 1,
          kind: 'PLAN_IMPORT',
          status: 'PENDING',
          subjectKey: 'athlete:7',
          userId: 1,
          athleteId: 7,
          input: { ...source, startDate: '2026-12-18', timeZone: 'UTC' },
          result: null,
          errorCode: null,
          errorDetail: null,
          requestedAt: now,
          createdAt: now,
          updatedAt: now,
        },
        user: { userId: 1 } as InsightRun['user'],
        model: {} as InsightRun['model'],
        language: 'English',
      });

      expect(result).toMatchObject({
        sessions: [
          { name: 'Mountain endurance', objectives: ['ENDURANCE', 'CLIMBING'] },
          { name: 'Unclassified ride', objectives: [] },
        ],
        remarks: [],
      });
      const prompt = generateObject.mock.calls[0][2];
      if ('image' in input) {
        expect(prompt).toMatchObject({ image: input.image });
      } else {
        expect(prompt).toContain(input.text);
      }
    },
  );
});
