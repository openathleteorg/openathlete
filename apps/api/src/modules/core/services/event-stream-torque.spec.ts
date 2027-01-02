import { compressActivityStream } from '../helpers/activity-stream';
import { EventService } from './event.service';

jest.mock('@garmin/fitsdk', () => ({}));
jest.mock('src/modules/auth/services/casl-prisma', () => ({
  accessibleBy: () => ({ Event: {} }),
}));

function getStream(
  sport: string,
  keys: string[],
  resolution = 4,
  recorded: object = {
    time: [0, 1, 2, 3],
    watts: [300, 300, 300, 0],
    cadence: [90, 0, 60, 90],
  },
) {
  const activity = { sport, stream: compressActivityStream(recorded) };
  const prisma = {
    event: {
      findFirst: jest.fn().mockResolvedValue({
        eventId: 1,
        athleteId: 42,
        startDate: new Date('2026-12-25T10:00:00Z'),
        activity,
      }),
    },
    eventActivity: { findUnique: jest.fn().mockResolvedValue(activity) },
  };
  const service = new EventService(
    prisma as never,
    { getFor: jest.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return service.getEventStream(
    { userId: 1 } as never,
    1,
    resolution,
    keys as never,
  );
}

describe('torque in the activity stream', () => {
  it('is computed from power and cadence, even when only torque is asked', async () => {
    const stream = await getStream('CYCLING', ['torque']);
    expect(Object.keys(stream)).toEqual(['torque']);
    expect(stream.torque).toEqual([
      expect.closeTo(31.83, 2),
      null,
      expect.closeTo(47.75, 2),
      0,
    ]);
  });

  it('is computed before the samples are thinned out', async () => {
    const stream = await getStream('CYCLING', ['time', 'torque'], 2);
    expect(stream.time).toEqual([0, 2]);
    expect(stream.torque).toEqual([
      expect.closeTo(31.83, 2),
      expect.closeTo(47.75, 2),
    ]);
  });

  it.each(['RUNNING', 'E_BIKE_RIDE'])('is left out for %s', async (sport) => {
    expect(await getStream(sport, ['torque', 'watts'])).not.toHaveProperty(
      'torque',
    );
  });

  it('is left out without a cadence channel', async () => {
    const stream = await getStream('CYCLING', ['torque', 'watts'], 4, {
      time: [0, 1],
      watts: [300, 300],
    });
    expect(Object.keys(stream)).toEqual(['watts']);
  });

  it('is left out unless asked for', async () => {
    expect(await getStream('CYCLING', ['watts'])).not.toHaveProperty('torque');
  });
});
