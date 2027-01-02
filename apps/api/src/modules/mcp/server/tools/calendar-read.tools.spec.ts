import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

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
  // Recorded, but never served unless asked for
  latlng: time.map((s) => [46.1234567 + s * 1e-5, 4.7654321]),
});

type ToolConfig = {
  description: string;
  inputSchema: Record<string, z.ZodTypeAny>;
  outputSchema: z.ZodObject<z.ZodRawShape>;
};

function setup(
  activity: Record<string, unknown> | null,
  stream = STREAM,
  { isSelf = true, healthFree = false } = {},
) {
  const tools: Record<string, Tool> = {};
  const configs: Record<string, ToolConfig> = {};
  const server = {
    registerTool: (name: string, config: ToolConfig, handler: Tool) => {
      tools[name] = handler;
      configs[name] = config;
    },
  };
  const findUniqueOrThrow = jest.fn().mockResolvedValue({ stream });
  const deps = {
    prisma: {
      event: {
        findFirst: jest.fn().mockResolvedValue({
          eventId: 7,
          type: 'ACTIVITY',
          name: 'Evening session',
          startDate: new Date('2026-11-29T10:54:00Z'),
          activity,
        }),
      },
      eventActivity: { findUniqueOrThrow },
      trainingZone: { findMany: jest.fn().mockResolvedValue([]) },
    },
    abilities: { getFor: jest.fn().mockResolvedValue({}) },
  };
  const ctx = {
    user: { userId: 1 },
    healthFree,
    athleteOfEvent: jest.fn().mockResolvedValue({
      athleteId: 42,
      timeZone: 'Europe/Paris',
      today: '2026-12-10',
      isSelf,
    }),
  };
  registerCalendarReadTools(server as never, ctx as never, deps as never);
  return { tools, configs, findUniqueOrThrow };
}

const run = {
  eventActivityId: 3,
  sport: 'TRAIL_RUNNING',
  provider: 'GARMIN',
  deviceName: 'Forerunner 965',
};

describe('get_activity', () => {
  it('gives the strength sets as done', async () => {
    const { tools, findUniqueOrThrow } = setup({
      ...run,
      sport: 'STRENGTH',
      movingTime: 1800,
      segments: [],
      trainingLoadEntries: [],
    });
    const set = { seconds: null, skipped: false };
    findUniqueOrThrow.mockResolvedValue({
      segments: [],
      feedbackQuestions: [],
      strengthLog: {
        version: 1,
        sets: [
          {
            ...set,
            key: 'a',
            exerciseRef: 'c:barbell-full-squat',
            name: 'Squat',
            reps: 8,
            load: 60,
          },
          {
            ...set,
            key: 'b',
            exerciseRef: null,
            name: 'Plank',
            reps: null,
            load: null,
            skipped: true,
          },
        ],
        amrapRounds: { c: 4 },
      },
    });

    const result = await tools.get_activity({ eventId: 7 });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      strength: {
        sets: [
          {
            exercise: 'Squat',
            exerciseRef: 'c:barbell-full-squat',
            reps: 8,
            loadKg: 60,
          },
          { exercise: 'Plank', skipped: true },
        ],
        amrapRounds: [4],
      },
    });
  });
});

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
      select: { stream: true, storedStream: true },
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

  it('gives the running dynamics the watch recorded, without asking for them', async () => {
    const stream = compressActivityStream({
      time,
      // Walks the second minute
      stanceTime: time.map((s) => (s < 60 ? 276.6 : null)),
      verticalOscillation: time.map(() => 92.34),
      verticalRatio: time.map(() => 8.16),
      stepLength: time.map(() => 1130.4),
      respiration: time.map(() => 35.2),
    });

    const result = await setup(run, stream).tools.get_activity_streams({
      eventId: 7,
      intervalSeconds: 60,
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      stanceTime: [277, null],
      verticalOscillation: [92.3, 92.3],
      verticalRatio: [8.2, 8.2],
      stepLength: [1130, 1130],
      respiration: [35, 35],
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

  describe('position', () => {
    it('gives the athlete the route of their own activity, to about a metre', async () => {
      const { tools } = setup(run);

      const result = await tools.get_activity_streams({
        eventId: 7,
        intervalSeconds: 60,
        channels: ['position'],
      });

      expect(result.isError).toBeFalsy();
      // Middles at 30 and 90 s
      expect(result.structuredContent).toMatchObject({
        points: 2,
        position: [
          [46.12376, 4.76543],
          [46.12436, 4.76543],
        ],
      });
      expect(result.structuredContent).not.toHaveProperty('heartrate');
    });

    it("refuses it on a coached athlete's activity", async () => {
      const result = await setup(run, STREAM, {
        isSelf: false,
      }).tools.get_activity_streams({
        eventId: 7,
        intervalSeconds: 60,
        channels: ['heartrate', 'position'],
      });

      expect(result.isError).toBe(true);
    });

    it('is not offered in the ChatGPT profile', async () => {
      const { tools, configs } = setup(run, STREAM, { healthFree: true });
      const config = configs.get_activity_streams;

      expect(config.inputSchema.channels.safeParse(['position']).success).toBe(
        false,
      );
      expect(config.outputSchema.shape).not.toHaveProperty('position');
      expect(config.description).not.toContain('position');
      const result = await tools.get_activity_streams({
        eventId: 7,
        intervalSeconds: 60,
        channels: ['position'],
      });
      expect(result.isError).toBe(true);
    });
  });
});
