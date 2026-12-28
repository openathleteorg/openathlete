import { trainingEventSchema } from '@openathlete/shared';

import { generatedTrainingSessionSchema } from './event-generation.schema';
import { generatedEventWindow } from './event-schedule';

const session = {
  type: 'TRAINING',
  name: 'Easy cycling',
  sport: 'CYCLING',
  description: 'An easy session',
  goalDuration: 2400,
  workout: {
    steps: [{ stepType: 'STEADY', durationType: 'TIME', durationValue: 2400 }],
  },
};

describe('generated training session dates', () => {
  it('accepts valid session content without asking the model for dates', () => {
    expect(trainingEventSchema.safeParse(session).success).toBe(false);
    expect(generatedTrainingSessionSchema.safeParse(session).success).toBe(
      true,
    );
    expect(generatedTrainingSessionSchema.shape).not.toHaveProperty(
      'startDate',
    );
    expect(generatedTrainingSessionSchema.shape).not.toHaveProperty('endDate');
  });

  it('discards unusable model dates without discarding the workout', () => {
    const output = generatedTrainingSessionSchema.parse({
      ...session,
      startDate: 'today',
      endDate: {},
    });
    expect(output).not.toHaveProperty('startDate');
    expect(output).not.toHaveProperty('endDate');
    expect(output.workout?.steps).toHaveLength(1);
  });

  it('retains valid session objectives and rejects invalid or repeated values', () => {
    expect(
      generatedTrainingSessionSchema.parse({
        ...session,
        objectives: ['ENDURANCE', 'CLIMBING'],
      }).objectives,
    ).toEqual(['ENDURANCE', 'CLIMBING']);
    for (const objectives of [['UNKNOWN'], ['TEMPO', 'TEMPO']]) {
      expect(
        generatedTrainingSessionSchema.safeParse({ ...session, objectives })
          .success,
      ).toBe(false);
    }
  });

  it('still rejects an invalid sport or workout step', () => {
    expect(
      generatedTrainingSessionSchema.safeParse({ ...session, sport: 'INVALID' })
        .success,
    ).toBe(false);
    expect(
      generatedTrainingSessionSchema.safeParse({
        ...session,
        workout: { steps: [{ stepType: 'INVALID' }] },
      }).success,
    ).toBe(false);
  });

  it('keeps the requested calendar day and time zone authoritative', () => {
    const output = generatedTrainingSessionSchema.parse({
      ...session,
      startDate: '2000-01-01',
      endDate: '2000-01-02',
    });
    const window = generatedEventWindow(
      '2026-12-06',
      'America/Bogota',
      output.goalDuration,
    );
    expect(window.startDate.toISOString()).toBe('2026-12-06T17:00:00.000Z');
    expect(window.endDate.toISOString()).toBe('2026-12-06T17:40:00.000Z');
  });
});
