import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { compressActivityStream } from 'src/modules/core/helpers/activity-stream';

import { GARMIN_ATTRIBUTION } from '../presenters';
import { registerCalendarReadTools } from './calendar-read.tools';

// The CASL filter needs a real ability; the reads are mocked anyway
jest.mock('src/modules/auth/services/casl-prisma', () => ({
  accessibleBy: () => ({ Event: {} }),
}));

type Tool = (args: unknown) => Promise<CallToolResult>;

const time = Array.from({ length: 121 }, (_, i) => i);
const STREAM = compressActivityStream({
  time,
  heartrate: time.map((s) => (s < 60 ? 130 : 150)),
  altitude: time.map((s) => 500 + s),
  // 4 m/s: 4:10 per km
  distance: time.map((s) => s * 4),
  speed: time.map(() => 4),
});

function setup(activity: Record<string, unknown> | null, stream = STREAM) {
  const tools: Record<string, Tool> = {};
  const server = {
    registerTool: (name: string, _config: unknown, handler: Tool) => {
      tools[name] = handler;
    },
  };
  const findUniqueOrThrow = jest.fn().mockResolvedValue({ stream });
  const deps = {
    prisma: {
      event: {
        findFirst: jest.fn().mockResolvedValue({
          eventId: 7,
          startDate: new Date('2026-11-29T10:54:00Z'),
          activity,
        }),
      },
      eventActivity: { findUniqueOrThrow },
    },
    abilities: { getFor: jest.fn().mockResolvedValue({}) },
  };
  const ctx = {
    user: { userId: 1 },
    healthFree: false,
    athleteOfEvent: jest.fn().mockResolvedValue({
      athleteId: 42,
      timeZone: 'Europe/Paris',
      today: '2026-12-10',
    }),
  };
  registerCalendarReadTools(server as never, ctx as never, deps as never);
  return { tools, findUniqueOrThrow };
}

const run = {
  eventActivityId: 3,
  sport: 'TRAIL_RUNNING',
  provider: 'GARMIN',
  deviceName: 'Forerunner 965',
};

describe('get_activity_streams', () => {
  it('returns the averaged streams in the units the other tools use', async () => {
    const { tools, findUniqueOrThrow } = setup(run);

    const result = await tools.get_activity_streams({
      eventId: 7,
      intervalSeconds: 60,
    });

    expect(result.isError).toBeFalsy();
    expect(findUniqueOrThrow).toHaveBeenCalledWith({
      where: { eventActivityId: 3 },
      select: { stream: true },
    });
    expect(result.structuredContent).toEqual({
      eventId: 7,
      sport: 'TRAIL_RUNNING',
      start: '2026-11-29T11:54+01:00',
      intervalSeconds: 60,
      window: { fromSeconds: 0, toSeconds: 120 },
      points: 2,
      t: [0, 60],
      heartrate: [130, 150],
      altitude: [530, 590],
      paceSecondsPerKm: [250, 250],
      distanceKm: [0.24, 0.48],
      source: 'Garmin Forerunner 965',
      attribution: GARMIN_ATTRIBUTION,
    });
  });

  it('gives a speed for sports read in km/h, and no attribution off Garmin', async () => {
    const { tools } = setup({
      ...run,
      sport: 'CYCLING',
      provider: 'SUUNTO',
      deviceName: 'Suunto 9 Baro',
    });

    const result = await tools.get_activity_streams({
      eventId: 7,
      intervalSeconds: 60,
      channels: ['speed'],
    });

    expect(result.structuredContent).toMatchObject({
      speedKmh: [14.4, 14.4],
    });
    expect(result.structuredContent).not.toHaveProperty('paceSecondsPerKm');
    expect(result.structuredContent).not.toHaveProperty('source');
    expect(result.structuredContent).not.toHaveProperty('attribution');
  });

  it('refuses a planned session, a window that ends before it starts or starts after the end, and an activity without samples', async () => {
    const planned = await setup(null).tools.get_activity_streams({
      eventId: 7,
      intervalSeconds: 30,
    });
    expect(planned.isError).toBe(true);

    const backwards = await setup(run).tools.get_activity_streams({
      eventId: 7,
      intervalSeconds: 30,
      fromSeconds: 90,
      toSeconds: 30,
    });
    expect(backwards.isError).toBe(true);

    const pastEnd = await setup(run).tools.get_activity_streams({
      eventId: 7,
      intervalSeconds: 30,
      fromSeconds: 100_000,
    });
    expect(pastEnd.isError).toBe(true);

    const empty = await setup(run, null as never).tools.get_activity_streams({
      eventId: 7,
      intervalSeconds: 30,
    });
    expect(empty.isError).toBe(true);
  });
});
