import { ActivityImportedEvent } from 'src/events';

import { TrainingLoadListener } from './training-load.listener';

function setup(activity: Record<string, unknown> | null) {
  const prisma = {
    eventActivity: { findUnique: jest.fn().mockResolvedValue(activity) },
    athlete: {
      findUnique: jest.fn().mockResolvedValue({
        athleteId: 9,
        user: { userId: 7, email: 'a@b.c', firstName: 'A', lastName: 'B' },
      }),
    },
    athleteMetric: {
      findFirst: jest.fn().mockResolvedValue({ athleteId: 9, value: 190 }),
    },
  };
  return { prisma };
}

function build(listenerDeps: {
  prisma: unknown;
  loads?: { calculateActivityLoad?: jest.Mock };
  queue?: { addTrainingLoadRecalcJob?: jest.Mock };
}) {
  const loads = {
    calculateActivityLoad: jest.fn().mockResolvedValue({}),
    ...listenerDeps.loads,
  };
  const queue = {
    addTrainingLoadRecalcJob: jest.fn().mockResolvedValue(undefined),
    ...listenerDeps.queue,
  };
  const listener = new TrainingLoadListener(
    loads as never,
    listenerDeps.prisma as never,
    queue as never,
  );
  return { listener, loads, queue };
}

const emit = (eventActivityId: number, eventId: number) =>
  new ActivityImportedEvent({ eventActivityId, eventId });

const event = (athleteId: number) => ({ event: { athleteId } });

describe('TrainingLoadListener', () => {
  it('computes TRIMP when heart rate and the HR metrics are available', async () => {
    const { prisma } = setup({
      rpe: 0.6,
      averageHeartrate: 150,
      ...event(9),
    });
    const { listener, loads, queue } = build({ prisma });

    await listener.handleActivityImport(emit(5, 50));

    expect(loads.calculateActivityLoad).toHaveBeenCalledWith(
      expect.objectContaining({ athlete: { athleteId: 9 } }),
      50,
      'FOSTER_RPE',
    );
    expect(loads.calculateActivityLoad).toHaveBeenCalledWith(
      expect.objectContaining({ athlete: { athleteId: 9 } }),
      50,
      'TRIMP',
    );
    expect(queue.addTrainingLoadRecalcJob).not.toHaveBeenCalled();
  });

  it('queues the athlete-wide recalculation when the HR metrics are missing', async () => {
    const { prisma } = setup({
      rpe: 0.6,
      averageHeartrate: 150,
      ...event(9),
    });
    const { listener, loads, queue } = build({ prisma });
    // HR_REST not imported yet
    (prisma.athleteMetric.findFirst as jest.Mock).mockImplementation(() =>
      Promise.resolve(null),
    );

    await listener.handleActivityImport(emit(5, 50));

    expect(loads.calculateActivityLoad).toHaveBeenCalledTimes(1);
    expect(loads.calculateActivityLoad).toHaveBeenCalledWith(
      expect.anything(),
      50,
      'FOSTER_RPE',
    );
    expect(queue.addTrainingLoadRecalcJob).toHaveBeenCalledWith(9);
  });

  it('queues nothing for an activity without heart rate', async () => {
    const { prisma } = setup({ rpe: 0.6, averageHeartrate: null, ...event(9) });
    const { listener, loads, queue } = build({ prisma });

    await listener.handleActivityImport(emit(5, 50));

    expect(loads.calculateActivityLoad).toHaveBeenCalledWith(
      expect.anything(),
      50,
      'FOSTER_RPE',
    );
    expect(queue.addTrainingLoadRecalcJob).not.toHaveBeenCalled();
  });
});
