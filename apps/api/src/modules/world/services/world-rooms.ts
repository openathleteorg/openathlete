import type {
  WorldEntry,
  WorldProfile,
  WorldSnapshot,
  WorldStateDto,
} from '@openathlete/shared';
import { WORLD_MIN_SEND_MS, WORLD_SILENCE_MS } from '@openathlete/shared';

/** A profile is sent again this often, for riders who missed it, ms */
const PROFILE_EVERY_MS = 15000;

interface Rider {
  profile: WorldProfile;
  routeId: string;
  state: WorldStateDto | null;
  /** When the state was received, ms */
  at: number;
  /** A new state since the last tick */
  dirty: boolean;
  /** When the profile was last sent, ms; -Infinity: never */
  profileAt: number;
}

/**
 * The riders this server holds, by socket, sorted into rooms by route.
 * Each tick, a room's snapshot carries only the riders whose state changed
 * since the last one: with the senders' dead reckoning, a rider riding
 * steadily is in one snapshot every few seconds. With several API
 * instances, each ticks its own riders out to the room through the Redis
 * adapter, and the room's snapshots from all of them add up.
 */
export class WorldRooms {
  private readonly riders = new Map<string, Rider>();
  private readonly gone = new Map<string, string[]>();

  join(socketId: string, routeId: string, profile: WorldProfile) {
    const previous = this.riders.get(socketId);
    if (previous) this.leave(socketId);
    this.riders.set(socketId, {
      profile,
      routeId,
      state: null,
      at: 0,
      dirty: false,
      profileAt: -Infinity,
    });
  }

  /** The rider left: listed as gone in their room's next snapshot */
  leave(socketId: string): string | null {
    const rider = this.riders.get(socketId);
    if (!rider) return null;
    this.riders.delete(socketId);
    const list = this.gone.get(rider.routeId) ?? [];
    list.push(rider.profile.id);
    this.gone.set(rider.routeId, list);
    return rider.routeId;
  }

  /** Takes a state; false when it came too soon after the last one */
  update(socketId: string, state: WorldStateDto, now: number): boolean {
    const rider = this.riders.get(socketId);
    if (!rider) return false;
    if (rider.state && now - rider.at < WORLD_MIN_SEND_MS) return false;
    rider.state = state;
    rider.at = now;
    rider.dirty = true;
    return true;
  }

  /** Everyone this server holds on a route, for a rider joining it */
  roster(routeId: string, except: string, now: number): WorldSnapshot {
    const riders: WorldEntry[] = [];
    const profiles: WorldProfile[] = [];
    for (const [socketId, rider] of this.riders) {
      if (rider.routeId !== routeId || socketId === except) continue;
      profiles.push(rider.profile);
      if (rider.state) riders.push(entry(rider, now));
    }
    return { riders, profiles };
  }

  /**
   * A tick: each room's snapshot of what changed, riders silent too long
   * dropped. Rooms with nothing new are left out
   */
  tick(now: number): { routeId: string; snapshot: WorldSnapshot }[] {
    for (const [socketId, rider] of this.riders)
      if (rider.state && now - rider.at > WORLD_SILENCE_MS)
        this.leave(socketId);
    const rooms = new Map<string, WorldSnapshot>();
    const room = (routeId: string) => {
      let snapshot = rooms.get(routeId);
      if (!snapshot) {
        snapshot = { riders: [] };
        rooms.set(routeId, snapshot);
      }
      return snapshot;
    };
    for (const rider of this.riders.values()) {
      if (!rider.state) continue;
      if (rider.dirty) {
        room(rider.routeId).riders.push(entry(rider, now));
        rider.dirty = false;
      }
      if (now - rider.profileAt > PROFILE_EVERY_MS) {
        const snapshot = room(rider.routeId);
        (snapshot.profiles ??= []).push(rider.profile);
        rider.profileAt = now;
      }
    }
    for (const [routeId, ids] of this.gone) room(routeId).left = ids;
    this.gone.clear();
    return [...rooms].map(([routeId, snapshot]) => ({ routeId, snapshot }));
  }

  get size() {
    return this.riders.size;
  }
}

const entry = (rider: Rider, now: number): WorldEntry => {
  const [distance, speed, power, cadence] = rider.state!;
  return [
    rider.profile.id,
    Math.round(distance * 10) / 10,
    Math.round(speed * 100) / 100,
    Math.round(power),
    Math.round(cadence),
    now - rider.at,
  ];
};
