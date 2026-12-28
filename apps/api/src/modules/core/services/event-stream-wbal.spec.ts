import { compressActivityStream } from '../helpers/activity-stream';
import { EventService } from './event.service';

jest.mock('@garmin/fitsdk', () => ({}));
jest.mock('src/modules/auth/services/casl-prisma', () => ({
  accessibleBy: () => ({ Event: {} }),
}));

it("reads W' and CP on the athlete's own day", async () => {
  // Christmas Eve at 20:00 in New York, already the 25th in UTC
  const startDate = new Date('2026-12-25T01:00:00Z');
  const activity = {
    sport: 'CYCLING',
    stream: compressActivityStream({
      time: [0, 1, 2, 3],
      watts: [300, 300, 300, 300],
    }),
  };
  const prisma = {
    event: {
      findFirst: jest.fn().mockResolvedValue({
        eventId: 1,
        athleteId: 42,
        startDate,
        activity,
        athlete: { user: { timeZone: 'America/New_York' } },
      }),
    },
    eventActivity: { findUnique: jest.fn().mockResolvedValue(activity) },
  };
  const getParameters = jest.fn().mockResolvedValue({ cp: 250, wPrime: 20000 });
  const service = new EventService(
    prisma as never,
    { getFor: jest.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { getParameters } as never,
    {} as never,
  );

  await service.getEventStream({ userId: 1 } as never, 1, 1, [
    'wbal',
    'watts',
    'time',
  ]);

  expect(getParameters).toHaveBeenCalledWith(
    42,
    new Date('2026-12-24T00:00:00Z'),
  );
});
