import { WORLD_MIN_SEND_MS, WORLD_SILENCE_MS } from '@openathlete/shared';

import { WorldRooms } from './world-rooms';

const profile = (id: string) => ({ id, name: `Rider ${id}`, look: {} });

describe('WorldRooms', () => {
  it('sends only the riders whose state changed, once each', () => {
    const rooms = new WorldRooms();
    rooms.join('a', 'col-pic', profile('1'));
    rooms.join('b', 'col-pic', profile('2'));
    rooms.update('a', [100, 8, 200, 90], 0);
    rooms.update('b', [120, 9, 250, 85], 0);
    const first = rooms.tick(100);
    expect(first).toHaveLength(1);
    expect(first[0].snapshot.riders.map((r) => r[0]).sort()).toEqual([
      '1',
      '2',
    ]);
    expect(first[0].snapshot.profiles).toHaveLength(2);
    // The age says how old each state is at the tick
    expect(first[0].snapshot.riders[0][5]).toBe(100);
    // Nothing new: nothing sent
    expect(rooms.tick(600)).toEqual([]);
    rooms.update('a', [104, 8, 200, 90], 700);
    const third = rooms.tick(1100);
    expect(third[0].snapshot.riders.map((r) => r[0])).toEqual(['1']);
    expect(third[0].snapshot.profiles).toBeUndefined();
  });

  it('keeps the routes apart', () => {
    const rooms = new WorldRooms();
    rooms.join('a', 'col-pic', profile('1'));
    rooms.join('b', 'harbour', profile('2'));
    rooms.update('a', [1, 1, 1, 1], 0);
    rooms.update('b', [2, 2, 2, 2], 0);
    const snapshots = rooms.tick(10);
    expect(snapshots.map((s) => s.routeId).sort()).toEqual([
      'col-pic',
      'harbour',
    ]);
    for (const { snapshot } of snapshots)
      expect(snapshot.riders).toHaveLength(1);
  });

  it('refuses states sent too often', () => {
    const rooms = new WorldRooms();
    rooms.join('a', 'r', profile('1'));
    expect(rooms.update('a', [1, 1, 1, 1], 0)).toBe(true);
    expect(rooms.update('a', [2, 1, 1, 1], WORLD_MIN_SEND_MS - 1)).toBe(false);
    expect(rooms.update('a', [2, 1, 1, 1], WORLD_MIN_SEND_MS)).toBe(true);
  });

  it('tells the room who left, and drops the silent', () => {
    const rooms = new WorldRooms();
    rooms.join('a', 'r', profile('1'));
    rooms.join('b', 'r', profile('2'));
    rooms.update('a', [1, 1, 1, 1], 0);
    rooms.update('b', [1, 1, 1, 1], 0);
    rooms.tick(1);
    rooms.leave('a');
    expect(rooms.tick(2)[0].snapshot.left).toEqual(['1']);
    const late = rooms.tick(WORLD_SILENCE_MS + 10);
    expect(late[0].snapshot.left).toEqual(['2']);
    expect(rooms.size).toBe(0);
  });

  it('gives a newcomer everyone already on the route', () => {
    const rooms = new WorldRooms();
    rooms.join('a', 'r', profile('1'));
    rooms.update('a', [50, 5, 100, 80], 0);
    rooms.join('b', 'r', profile('2'));
    const roster = rooms.roster('r', 'b', 300);
    expect(roster.profiles?.map((p) => p.id)).toEqual(['1']);
    expect(roster.riders[0]).toEqual(['1', 50, 5, 100, 80, 300]);
  });
});
