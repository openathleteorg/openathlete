import type { Socket } from 'socket.io';

import { CoachingEndedEvent } from 'src/events';

import { CalendarGateway, calendarSubscribeSchema } from './calendar.gateway';

const USER_ID = 10;

function setup(found: { athleteId: number } | null) {
  const findFirst = jest.fn().mockResolvedValue(found);
  const gateway = new CalendarGateway(
    {} as never,
    { athlete: { findFirst } } as never,
  );
  const client = {
    id: 'socket',
    data: { user: { userId: USER_ID, email: 'user@example.test' } },
    join: jest.fn(),
    emit: jest.fn(),
  };
  return { gateway, findFirst, client, socket: client as unknown as Socket };
}

describe('CalendarGateway subscribe', () => {
  it("refuses an athlete the user neither is nor coaches, and joins no one's room", async () => {
    const { gateway, findFirst, client, socket } = setup(null);

    await gateway.handleSubscribe({ athleteId: 99 }, socket);

    expect(findFirst.mock.calls[0][0].where).toEqual({
      athleteId: 99,
      OR: [
        { userId: USER_ID },
        { coachAthletes: { some: { userId: USER_ID } } },
      ],
    });
    expect(client.join).not.toHaveBeenCalled();
    expect(client.emit.mock.calls).toEqual([['error', { error: 'Forbidden' }]]);
  });

  it('joins the room of an athlete the user is or coaches', async () => {
    const { gateway, client, socket } = setup({ athleteId: 42 });

    await gateway.handleSubscribe({ athleteId: 42 }, socket);

    expect(client.join).toHaveBeenCalledWith('athlete:42');
    expect(client.join).toHaveBeenCalledWith(`user:${USER_ID}`);
    expect(client.emit).toHaveBeenCalledWith('subscribed', { athleteId: 42 });
  });

  it("joins the user's own athlete when none is asked for", async () => {
    const { gateway, findFirst, client, socket } = setup({ athleteId: 12 });

    await gateway.handleSubscribe({}, socket);

    expect(findFirst.mock.calls[0][0].where).toEqual({ userId: USER_ID });
    expect(client.join).toHaveBeenCalledWith('athlete:12');
  });

  it('takes a former coach out of the room, and them only', () => {
    const { gateway } = setup(null);
    const socketsLeave = jest.fn();
    const inRoom = jest.fn(() => ({ socketsLeave }));
    gateway.server = { in: inRoom } as never;

    gateway.leaveEndedCoaching(
      new CoachingEndedEvent({ pairs: [{ userId: USER_ID, athleteId: 42 }] }),
    );

    expect(inRoom).toHaveBeenCalledWith(`user:${USER_ID}`);
    expect(socketsLeave.mock.calls).toEqual([['athlete:42']]);
  });

  it.each([0, -5, 1.5, '99', { gt: 0 }, null])(
    'rejects %p as an athlete id',
    (athleteId) => {
      expect(calendarSubscribeSchema.safeParse({ athleteId }).success).toBe(
        false,
      );
    },
  );
});
