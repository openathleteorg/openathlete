import { socketUrl } from '@/config';
import {
  type SocketAuthentication,
  keepSocketAuthenticated,
} from '@/utils/socket-auth';
import { type Socket, io } from 'socket.io-client';

import type { WorldSnapshot, WorldStateDto } from '@openathlete/shared';

import { DEFAULT_LOOK, type RiderLook, lookSchema } from '../rider/look';
import { Reckoner, RemoteTrack } from './reckoning';

/** Another rider on the route, as the ride draws them */
export interface RemoteRider {
  id: string;
  name: string;
  look: RiderLook;
  distance: number;
  speed: number;
  power: number;
  cadence: number;
}

interface Remote {
  profile: { name: string; look: RiderLook } | null;
  track: RemoteTrack;
}

/**
 * The ride's link to the other riders on its route, on the instance's own
 * server (a self-hosted instance's riders meet each other, never ours).
 * Joins once, then sends a state only when dead reckoning says so (see
 * reckoning.ts), and turns the server's snapshots into riders carried on
 * smoothly between them. Nothing here blocks the ride: offline, the ride
 * goes on alone.
 */
export class WorldNet {
  private readonly socket: Socket;
  private readonly auth: SocketAuthentication;
  private readonly reckoner = new Reckoner();
  private readonly remotes = new Map<string, Remote>();
  private joined = false;
  private self: string | null = null;
  private last = performance.now();

  constructor(
    private routeId: string,
    private look: RiderLook,
  ) {
    this.socket = io(socketUrl('world'), {
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });
    this.auth = keepSocketAuthenticated(this.socket);
    this.socket.on('connect', () => this.join());
    this.socket.on('disconnect', () => {
      this.joined = false;
    });
    this.socket.on('snapshot', (snapshot: WorldSnapshot) =>
      this.take(snapshot),
    );
  }

  private join() {
    this.socket.emit(
      'join',
      { routeId: this.routeId, look: this.look },
      (reply: { ok: boolean; id?: string; roster?: WorldSnapshot }) => {
        if (!reply?.ok) return;
        this.joined = true;
        this.self = reply.id ?? null;
        this.reckoner.reset();
        this.remotes.clear();
        if (reply.roster) this.take(reply.roster);
      },
    );
  }

  private take(snapshot: WorldSnapshot) {
    const now = performance.now();
    for (const profile of snapshot.profiles ?? []) {
      if (profile.id === this.self) continue;
      const remote = this.remotes.get(profile.id);
      const parsed = {
        name: profile.name,
        look: lookSchema.catch(DEFAULT_LOOK).parse(profile.look),
      };
      if (remote) remote.profile = parsed;
      else
        this.remotes.set(profile.id, {
          profile: parsed,
          track: new RemoteTrack(),
        });
    }
    for (const [id, distance, speed, power, cadence, age] of snapshot.riders) {
      if (id === this.self) continue;
      let remote = this.remotes.get(id);
      if (!remote) {
        remote = { profile: null, track: new RemoteTrack() };
        this.remotes.set(id, remote);
      }
      remote.track.receive(distance, speed, power, cadence, age, now);
    }
    for (const id of snapshot.left ?? []) {
      this.remotes.delete(id);
    }
  }

  /** The player's state now: sent if the others' guess needs it */
  send(distance: number, speed: number, power: number, cadence: number) {
    if (!this.joined) return;
    const now = performance.now();
    if (!this.reckoner.due(distance, speed, now)) return;
    this.reckoner.sentAt(distance, speed, now);
    const state: WorldStateDto = [
      Math.max(0, Math.round(distance * 10) / 10),
      Math.max(0, Math.round(speed * 100) / 100),
      Math.max(0, Math.round(power)),
      Math.max(0, Math.round(cadence)),
    ];
    // Volatile: a state lost on a bad line is replaced by the next
    this.socket.volatile.emit('state', state);
  }

  /** The others, carried on to now; those not yet introduced left out */
  riders(): RemoteRider[] {
    const now = performance.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const out: RemoteRider[] = [];
    for (const [id, remote] of this.remotes) {
      remote.track.step(dt);
      if (!remote.profile) continue;
      out.push({
        id,
        name: remote.profile.name,
        look: remote.profile.look,
        distance: remote.track.distance(now),
        speed: remote.track.speed,
        power: remote.track.power,
        cadence: remote.track.cadence,
      });
    }
    return out;
  }

  /** Another route: the room changes, the others with it */
  setRoute(routeId: string) {
    if (routeId === this.routeId) return;
    this.routeId = routeId;
    if (this.socket.connected) this.join();
  }

  setLook(look: RiderLook) {
    this.look = look;
    if (this.socket.connected) this.join();
  }

  dispose() {
    this.socket.emit('leave');
    this.auth.stop();
    this.socket.removeAllListeners();
    this.socket.disconnect();
  }
}
