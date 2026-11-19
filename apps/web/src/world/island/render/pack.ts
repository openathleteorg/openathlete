import * as THREE from 'three';

import type { RiderLook } from '../../rider/look';
import {
  BEARDS,
  BIKE_COLOURS,
  HAIR_COLOURS,
  HELMET_COLOURS,
  JERSEY_COLOURS,
  JERSEY_DESIGNS,
  SKINS,
} from '../../rider/look';
import type { BikeModel } from '../../rider/spec';
import { NpcRider } from '../../scene/npc-rider';
import { rng } from '../../scene/random';
import { poseOnRoute } from '../route-follower';
import type { IslandRoute } from '../routes';

/** Drawn this close to the player, m; placed again past REACH */
const SHOWN = 240;
const REACH = 290;
/** Where riders come back into the world: out of sight, ahead or behind, m */
const RESPAWN = [245, 280] as const;

/**
 * A rider's speed on a grade, m/s, from their speed on the flat: a climb
 * costs a lot (a 30 km/h rider climbs 8 % at about 15), a descent gives a
 * lot, up to a sensible limit
 */
export function speedOnGrade(pace: number, grade: number) {
  return grade > 0
    ? pace / (1 + grade * 13)
    : Math.min(17, pace * (1 - grade * 7));
}

interface Member {
  rider: NpcRider | null;
  look: RiderLook;
  /** Along the route, m */
  distance: number;
  /** Across the riding line, m: positive to the right */
  side: number;
  /** Speed on the flat, m/s */
  pace: number;
  cadence: number;
  speed: number;
  heading: number | null;
}

/**
 * Other riders on the route, at their own pace: they slow on the climbs and
 * fly down the descents, as riders do, and the player passes them or is
 * passed. Some ride in pairs. They keep to the player's stretch of road,
 * each one placed again out of sight once left far behind or gone far
 * ahead: a few riders make a road look busy.
 */
export class Pack {
  readonly object = new THREE.Group();
  /** Riders on the road around the player: fewer on a modest device */
  count = 10;
  private members: Member[] = [];
  private route: IslandRoute | null = null;
  private source: BikeModel | null = null;
  private lookOf: RiderLook | null = null;
  private readonly random: () => number;

  constructor(
    seed: number,
    /** The tarmac's top at a point, else `fallback` (the profile's height) */
    private readonly surface: (
      x: number,
      z: number,
      fallback: number,
    ) => number,
  ) {
    this.object.name = 'pack';
    this.random = rng(seed + 404);
  }

  /** Riders in their own kit, the player's shape (see NpcRider) */
  private lookFor(base: RiderLook): RiderLook {
    const one = <T>(values: readonly T[]) =>
      values[Math.floor(this.random() * values.length)];
    return {
      ...base,
      skin: one(SKINS),
      hairColour: one(HAIR_COLOURS),
      beard:
        base.face === 0 || base.beard !== 'none' ? base.beard : one(BEARDS),
      // Not the orange: on a rider seen from afar it reads as bare skin
      jersey: one(JERSEY_COLOURS.filter((colour) => colour !== 0xff8c5c)),
      design: one(JERSEY_DESIGNS),
      helmet: one(HELMET_COLOURS),
      bike: one(BIKE_COLOURS),
    };
  }

  /** Riders are dressed again: the player's look changed */
  reset() {
    for (const member of this.members) member.rider?.dispose();
    this.object.clear();
    this.members = [];
    this.source = null;
    this.lookOf = null;
  }

  /**
   * A pace near the player's, a little faster or slower: riders who pass,
   * or are passed, slowly, and so stay in sight a while. About 30 km/h
   * before the player is moving
   */
  private paceNear(playerSpeed: number) {
    const around = playerSpeed > 3 ? playerSpeed : 8.5;
    return Math.min(13, Math.max(6, around * (0.85 + this.random() * 0.3)));
  }

  private place(member: Member, player: number, ahead: boolean) {
    const [near, far] = RESPAWN;
    const gap = near + this.random() * (far - near);
    member.distance = player + (ahead ? gap : -gap);
    member.heading = null;
  }

  /**
   * A frame: each rider rides on at their pace for the grade under them.
   * `source` is the player's bike, copied for the others once it is the
   * game's (see WorldRider)
   */
  update(
    dtS: number,
    route: IslandRoute,
    playerDistance: number,
    playerSpeed: number,
    look: RiderLook,
    source: BikeModel | null,
  ) {
    if (!source) return;
    if (source !== this.source || look !== this.lookOf) {
      this.reset();
      this.source = source;
      this.lookOf = look;
    }
    if (route !== this.route) {
      for (const member of this.members) member.rider?.dispose();
      this.members = [];
      this.object.clear();
      this.route = route;
    }
    const length = route.points[route.points.length - 1].distanceM;
    // The pack made at the start: spread out around the player, some in
    // pairs
    while (this.members.length > this.count) {
      const member = this.members.pop()!;
      member.rider?.dispose();
      if (member.rider) this.object.remove(member.rider.object);
    }
    while (this.members.length < this.count) {
      const pair =
        this.members.length > 0 && this.members.length % 4 === 1
          ? this.members[this.members.length - 1]
          : null;
      const pace = pair ? pair.pace : this.paceNear(playerSpeed);
      const member: Member = {
        rider: null,
        look: this.lookFor(look),
        // Two abreast, chatting, left of the player's line; alone, either
        // side of it, never on it
        distance: pair
          ? pair.distance + (this.random() - 0.5) * 0.6
          : playerDistance - 120 + this.random() * 330,
        side: pair
          ? -1.6
          : this.members.length % 4 === 0
            ? -0.85
            : this.random() < 0.5
              ? -0.9 - this.random() * 0.4
              : 0.8 + this.random() * 0.3,
        pace,
        cadence: 78 + this.random() * 18,
        speed: pace,
        heading: null,
      };
      this.members.push(member);
    }

    for (const member of this.members) {
      const pose = poseOnRoute(route, member.distance);
      const target = speedOnGrade(member.pace, pose.grade);
      member.speed += (target - member.speed) * (1 - Math.exp(-dtS * 0.8));
      member.distance += member.speed * dtS;
      // Out of the route's end, or too far from the player: back into the
      // world out of sight, behind if faster than the player, else ahead
      const off = member.distance - playerDistance;
      const ended =
        !route.loop && (member.distance > length - 5 || member.distance < 0);
      if (Math.abs(off) > REACH || ended) {
        member.pace = this.paceNear(playerSpeed);
        member.speed = member.pace;
        // Back ahead if slower than the player, behind if faster: they
        // come into sight rather than out of it. Near a route's end,
        // behind
        const slower = member.pace <= playerSpeed || playerSpeed < 1;
        const room = route.loop || playerDistance + RESPAWN[1] < length;
        this.place(member, playerDistance, slower && room);
        if (!route.loop)
          member.distance = Math.min(length - 10, Math.max(0, member.distance));
      }
      const shown = Math.abs(member.distance - playerDistance) < SHOWN;
      if (!shown) {
        if (member.rider) member.rider.object.visible = false;
        continue;
      }
      if (!member.rider) {
        member.rider = new NpcRider(
          member.look,
          source,
          this.random() * Math.PI * 2,
        );
        this.object.add(member.rider.object);
      }
      const rider = member.rider;
      rider.object.visible = true;
      const at = poseOnRoute(route, member.distance);
      // Across the riding line by the rider's own offset
      const nx = -Math.sin(at.heading);
      const nz = Math.cos(at.heading);
      if (member.heading === null) member.heading = at.heading;
      let turn = at.heading - member.heading;
      turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
      member.heading += turn * (1 - Math.exp(-dtS * 20));
      const px = at.x + nx * member.side;
      const pz = at.z + nz * member.side;
      rider.object.position.set(px, this.surface(px, pz, at.y), pz);
      rider.object.rotation.set(0, -member.heading, Math.atan(at.grade), 'YZX');
      const cadence =
        at.grade < -0.04 && member.speed > 13 ? 0 : member.cadence;
      rider.update(dtS, cadence, member.speed, at.grade);
    }
  }

  /** How many riders are drawn now */
  drawn() {
    return this.members.filter((member) => member.rider?.object.visible).length;
  }

  dispose() {
    this.reset();
  }
}
