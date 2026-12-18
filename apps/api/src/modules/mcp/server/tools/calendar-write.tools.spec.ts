import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { BadRequestException } from '@nestjs/common';

import { ToolError } from '../context';
import { registerCalendarWriteTools } from './calendar-write.tools';

type Tool = (args: unknown) => Promise<CallToolResult>;

const ATHLETE_ID = 42;
const STRENGTH_ID = 10;
const OTHER_SESSION_ID = 11;
const CROSS_TRAINING_ID = 20;
const OTHER_ACTIVITY_ID = 21;

const linked = (eventId?: number) => ({
  relatedActivity: eventId ? { eventId } : null,
});
const linkedTo = (sessionId?: number) => ({
  relatedTraining: sessionId ? { eventId: sessionId } : null,
  relatedCompetition: null,
});

/** The rows the tools read before a change, by eventId */
function stored({
  sessionActivity,
  activitySession,
}: { sessionActivity?: number; activitySession?: number } = {}) {
  return {
    [STRENGTH_ID]: {
      eventId: STRENGTH_ID,
      type: 'TRAINING',
      athleteId: ATHLETE_ID,
      training: linked(sessionActivity),
      competition: null,
      activity: null,
    },
    [CROSS_TRAINING_ID]: {
      eventId: CROSS_TRAINING_ID,
      type: 'ACTIVITY',
      athleteId: ATHLETE_ID,
      training: null,
      competition: null,
      activity: linkedTo(activitySession),
    },
  } as Record<number, Record<string, unknown>>;
}

function setup(rows = stored(), calendar: unknown[] = [], healthFree = false) {
  const tools: Record<string, Tool> = {};
  const server = {
    registerTool: (name: string, _config: unknown, handler: Tool) => {
      tools[name] = handler;
    },
  };
  const findMany = jest.fn().mockResolvedValue(calendar);
  const setRelatedActivity = jest.fn().mockResolvedValue(undefined);
  const unsetRelatedActivity = jest.fn().mockResolvedValue(undefined);
  const deps = {
    prisma: {
      event: {
        findUnique: jest.fn(
          async ({ where }: { where: { eventId: number } }) =>
            rows[where.eventId] ?? null,
        ),
        findMany,
      },
      trainingZone: { findMany: jest.fn().mockResolvedValue([]) },
    },
    events: { setRelatedActivity, unsetRelatedActivity },
  };
  const ctx = {
    user: { userId: 1 },
    healthFree,
    athleteOfEvent: jest.fn().mockResolvedValue({
      athleteId: ATHLETE_ID,
      name: 'Ann Runner',
      timeZone: 'Europe/Paris',
      today: '2026-12-10',
      isSelf: true,
    }),
  };
  registerCalendarWriteTools(server as never, ctx as never, deps as never);
  return { tools, ctx, findMany, setRelatedActivity, unsetRelatedActivity };
}

const errorOf = (result: CallToolResult) => {
  expect(result.isError).toBe(true);
  return (result.content[0] as { text: string }).text;
};

/** The ids the result shows, as asked of the database */
const shownIds = (findMany: jest.Mock) =>
  (
    findMany.mock.calls[0][0] as { where: { eventId: { in: number[] } } }
  ).where.eventId.in.sort((a, b) => a - b);

describe('link_activity', () => {
  it('links an activity of another sport through the calendar service', async () => {
    const strengthSession = {
      eventId: STRENGTH_ID,
      type: 'TRAINING',
      name: 'Strength',
      startDate: new Date('2026-12-09T17:00:00Z'),
      seriesId: null,
      training: {
        sport: 'STRENGTH',
        description: '',
        goalDuration: 3600,
        goalDistance: null,
        goalElevationGain: null,
        goalRpe: null,
        estimatedLoad: null,
        workout: null,
        relatedActivity: { eventId: CROSS_TRAINING_ID, movingTime: 2700 },
        doneAt: null,
      },
      competition: null,
      note: null,
      questionnaire: null,
      activity: null,
    };
    const { tools, setRelatedActivity, findMany } = setup(stored(), [
      strengthSession,
    ]);

    const result = await tools.link_activity({
      sessionId: STRENGTH_ID,
      activityId: CROSS_TRAINING_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(setRelatedActivity).toHaveBeenCalledWith(
      { userId: 1 },
      STRENGTH_ID,
      CROSS_TRAINING_ID,
    );
    expect(shownIds(findMany)).toEqual([STRENGTH_ID, CROSS_TRAINING_ID]);
    expect(result.structuredContent).toEqual({
      count: 1,
      items: [
        expect.objectContaining({
          eventId: STRENGTH_ID,
          status: 'done',
          doneActivityId: CROSS_TRAINING_ID,
          completion: 75,
        }),
      ],
    });
  });

  it('reports the session the activity leaves and the activity the session drops', async () => {
    const { tools, findMany } = setup(
      stored({
        sessionActivity: OTHER_ACTIVITY_ID,
        activitySession: OTHER_SESSION_ID,
      }),
    );

    const result = await tools.link_activity({
      sessionId: STRENGTH_ID,
      activityId: CROSS_TRAINING_ID,
    });

    expect(result.structuredContent).toMatchObject({
      movedFromSessionId: OTHER_SESSION_ID,
      unlinkedActivityId: OTHER_ACTIVITY_ID,
    });
    expect(shownIds(findMany)).toEqual([
      STRENGTH_ID,
      OTHER_SESSION_ID,
      CROSS_TRAINING_ID,
      OTHER_ACTIVITY_ID,
    ]);
  });

  it('reports no move when the activity is already linked to the session', async () => {
    const { tools, setRelatedActivity } = setup(
      stored({
        sessionActivity: CROSS_TRAINING_ID,
        activitySession: STRENGTH_ID,
      }),
    );

    const result = await tools.link_activity({
      sessionId: STRENGTH_ID,
      activityId: CROSS_TRAINING_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(setRelatedActivity).toHaveBeenCalledTimes(1);
    expect(result.structuredContent?.movedFromSessionId).toBeUndefined();
    expect(result.structuredContent?.unlinkedActivityId).toBeUndefined();
  });

  it("refuses another athlete's activity as not found", async () => {
    const rows = stored();
    rows[CROSS_TRAINING_ID].athleteId = 7;
    const { tools, setRelatedActivity } = setup(rows);

    const message = errorOf(
      await tools.link_activity({
        sessionId: STRENGTH_ID,
        activityId: CROSS_TRAINING_ID,
      }),
    );

    expect(message).toContain(`Activity ${CROSS_TRAINING_ID} not found`);
    expect(setRelatedActivity).not.toHaveBeenCalled();
  });

  it('refuses a session the user cannot reach', async () => {
    const { tools, ctx, setRelatedActivity } = setup();
    ctx.athleteOfEvent.mockRejectedValue(
      new ToolError(
        `Event ${STRENGTH_ID} not found: get_calendar lists the events and their ids.`,
      ),
    );

    const message = errorOf(
      await tools.link_activity({
        sessionId: STRENGTH_ID,
        activityId: CROSS_TRAINING_ID,
      }),
    );

    expect(message).toContain('not found');
    expect(setRelatedActivity).not.toHaveBeenCalled();
  });

  it('points out swapped ids', async () => {
    const { tools, setRelatedActivity } = setup(
      stored({ activitySession: OTHER_SESSION_ID }),
    );

    const message = errorOf(
      await tools.link_activity({
        sessionId: CROSS_TRAINING_ID,
        activityId: STRENGTH_ID,
      }),
    );

    expect(message).toContain('is a recorded activity');
    expect(message).toContain(`linked to ${OTHER_SESSION_ID}`);
    expect(setRelatedActivity).not.toHaveBeenCalled();
  });

  it('refuses a note as the session', async () => {
    const rows = stored();
    rows[STRENGTH_ID].type = 'NOTE';
    const { tools, setRelatedActivity } = setup(rows);

    const message = errorOf(
      await tools.link_activity({
        sessionId: STRENGTH_ID,
        activityId: CROSS_TRAINING_ID,
      }),
    );

    expect(message).toContain('not a planned session or race');
    expect(setRelatedActivity).not.toHaveBeenCalled();
  });

  it('refuses a planned session as the activity', async () => {
    const rows = stored();
    rows[OTHER_SESSION_ID] = {
      ...rows[STRENGTH_ID],
      eventId: OTHER_SESSION_ID,
    };
    const { tools, setRelatedActivity } = setup(rows);

    const message = errorOf(
      await tools.link_activity({
        sessionId: STRENGTH_ID,
        activityId: OTHER_SESSION_ID,
      }),
    );

    expect(message).toContain('is not a recorded activity');
    expect(setRelatedActivity).not.toHaveBeenCalled();
  });

  it("passes on the service's refusal", async () => {
    const { tools, setRelatedActivity } = setup();
    setRelatedActivity.mockRejectedValue(
      new BadRequestException(
        'The activity and the session belong to different athletes',
      ),
    );

    const message = errorOf(
      await tools.link_activity({
        sessionId: STRENGTH_ID,
        activityId: CROSS_TRAINING_ID,
      }),
    );

    expect(message).toBe(
      'The activity and the session belong to different athletes',
    );
  });
});

describe('unlink_activity', () => {
  it('unlinks the activity and shows both again', async () => {
    const { tools, unsetRelatedActivity, findMany } = setup(
      stored({ sessionActivity: CROSS_TRAINING_ID }),
    );

    const result = await tools.unlink_activity({ sessionId: STRENGTH_ID });

    expect(result.isError).toBeFalsy();
    expect(unsetRelatedActivity).toHaveBeenCalledWith(
      { userId: 1 },
      STRENGTH_ID,
    );
    expect(shownIds(findMany)).toEqual([STRENGTH_ID, CROSS_TRAINING_ID]);
    expect(result.structuredContent).toMatchObject({
      unlinkedActivityId: CROSS_TRAINING_ID,
    });
  });

  it('leaves a session with no activity as it is, through the service and its checks', async () => {
    const { tools, unsetRelatedActivity, findMany } = setup();

    const result = await tools.unlink_activity({ sessionId: STRENGTH_ID });

    expect(result.isError).toBeFalsy();
    expect(unsetRelatedActivity).toHaveBeenCalledWith(
      { userId: 1 },
      STRENGTH_ID,
    );
    expect(shownIds(findMany)).toEqual([STRENGTH_ID]);
    expect(result.structuredContent?.unlinkedActivityId).toBeUndefined();
  });

  it('points from an activity to its session', async () => {
    const { tools, unsetRelatedActivity } = setup(
      stored({ activitySession: STRENGTH_ID }),
    );

    const message = errorOf(
      await tools.unlink_activity({ sessionId: CROSS_TRAINING_ID }),
    );

    expect(message).toContain(`linked to ${STRENGTH_ID}`);
    expect(unsetRelatedActivity).not.toHaveBeenCalled();
  });
});

describe('linking for a health-free client', () => {
  it('is not offered while the ChatGPT plugin is in review', () => {
    const { tools } = setup(stored(), [], true);

    expect(tools.link_activity).toBeUndefined();
    expect(tools.unlink_activity).toBeUndefined();
    // The other calendar tools stay
    expect(tools.plan_sessions).toBeDefined();
  });
});
