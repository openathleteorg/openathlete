import { PlannedLoadInputsChangedEvent } from 'src/events';

import { TrainingZoneService } from './training-zone.service';

describe('TrainingZoneService and planned loads', () => {
  const zone = { trainingZoneId: 5, athleteId: 42, values: [] };
  const setup = () => {
    const prisma = {
      athlete: { findUnique: jest.fn().mockResolvedValue({ athleteId: 42 }) },
      trainingZone: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue(zone),
        update: jest.fn().mockResolvedValue(zone),
        delete: jest.fn().mockResolvedValue(zone),
        findUnique: jest.fn().mockResolvedValue(zone),
      },
      trainingZoneValue: { deleteMany: jest.fn() },
      eventActivity: { updateMany: jest.fn() },
    };
    const abilities = {
      getFor: jest.fn().mockResolvedValue({ can: () => true }),
    };
    const events = { emit: jest.fn() };
    const service = new TrainingZoneService(
      prisma as never,
      abilities as never,
      events as never,
    );
    return { events, service };
  };
  const user = { userId: 1 } as never;

  it('asks for the planned loads again when a zone is added, changed or removed', async () => {
    const { events, service } = setup();
    const dto = {
      athleteId: 42,
      name: 'Z4',
      type: 'PACE',
      color: '#000000',
      min: 3.5,
      max: 3.7,
      sports: [],
    };
    await service.create(user, dto as never);
    await service.update(user, 5, dto as never);
    await service.delete(user, 5);

    const changed = [
      PlannedLoadInputsChangedEvent.SLUG,
      new PlannedLoadInputsChangedEvent({ athleteId: 42 }),
    ];
    expect(events.emit.mock.calls).toEqual([changed, changed, changed]);
  });
});
