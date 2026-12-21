import { describe, expect, it, vi } from 'vitest';

import {
  EVENT_TYPE,
  SPORT_TYPE,
  type TrainingEvent,
  updateEventDtoSchema,
} from '@openathlete/shared';

import {
  NO_EQUIPMENT,
  eventFormSchema,
  withEquipmentId,
} from './event-form-schemas';
import { getFormDefaultValues } from './form-default-values';

vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));

describe('activity equipment', () => {
  it('sends the chosen equipment as an id, or null to detach it', () => {
    expect(withEquipmentId({ name: 'Run', equipment: '12' })).toEqual({
      name: 'Run',
      equipmentId: 12,
    });
    expect(withEquipmentId({ name: 'Run', equipment: NO_EQUIPMENT })).toEqual({
      name: 'Run',
      equipmentId: null,
    });
  });

  it('leaves events without equipment as they are', () => {
    expect(withEquipmentId({ name: 'Intervals' })).toEqual({
      name: 'Intervals',
    });
  });
});

describe('planned session objectives', () => {
  const session = {
    type: EVENT_TYPE.TRAINING,
    sport: SPORT_TYPE.RUNNING,
    name: 'Tempo',
    objectives: ['TEMPO', 'CADENCE'],
  } as TrainingEvent;

  it('keeps the saved selection on an unrelated edit and sends an explicit clear', () => {
    const defaults = getFormDefaultValues({ event: session });
    expect(
      eventFormSchema.parse({ ...defaults, name: 'New name' }),
    ).toMatchObject({
      objectives: ['TEMPO', 'CADENCE'],
    });
    expect(
      eventFormSchema.parse({ ...defaults, objectives: [] }),
    ).toMatchObject({
      objectives: [],
    });
  });

  it('accepts a session without objectives and rejects duplicate or unknown tags', () => {
    const type = EVENT_TYPE.TRAINING;
    expect(updateEventDtoSchema.parse({ type })).toEqual({ type });
    for (const objectives of [['TEMPO', 'TEMPO'], ['NOT_A_TAG']]) {
      expect(updateEventDtoSchema.safeParse({ type, objectives }).success).toBe(
        false,
      );
    }
  });
});
