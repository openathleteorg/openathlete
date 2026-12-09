import * as THREE from 'three';

import type { RemoteRider } from '../../net/world-net';
import { Traffic, type TrafficRider } from '../../ride/traffic';
import { buildBike } from '../../rider/bike';
import type { RiderLook } from '../../rider/look';
import {
  BEARDS,
  BIKE_COLOURS,
  FRAMES,
  HAIR_COLOURS,
  HELMET_COLOURS,
  HELMET_STYLES,
  JERSEY_COLOURS,
  JERSEY_DESIGNS,
  SKINS,
  WHEELS,
  bikeSpecOf,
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
/** Name tags over the real riders this close, m */
const TAGGED = 110;
/**
 * The layer the name tags are drawn on: the game's camera sees it, the
 * cameras that draw the shadows do not, or each tag would lay a dark
 * diamond on the road beside its rider
 */
export const TAG_LAYER = 1;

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

interface Bot {
  id: string;
  rider: NpcRider | null;
  look: RiderLook;
  /** Along the route, m */
  distance: number;
  /** Where on the road they ride when it is theirs: 0 the riding line */
  home: number;
  /** Speed on the flat, m/s */
  pace: number;
  cadence: number;
  speed: number;
  heading: number | null;
}

interface Remote {
  rider: NpcRider;
  tag: THREE.Sprite;
  look: RiderLook;
  heading: number | null;
}

/** A name over a rider: a rounded label, always facing the camera */
function nameTag(name: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d')!;
  const font = '700 40px Geist, "Helvetica Neue", Arial, sans-serif';
  c.font = font;
  const width = Math.ceil(c.measureText(name).width) + 44;
  canvas.width = width;
  canvas.height = 64;
  c.font = font;
  c.fillStyle = 'rgba(11, 20, 64, 0.82)';
  c.beginPath();
  c.roundRect(2, 4, width - 4, 56, 28);
  c.fill();
  c.fillStyle = '#4cffa9';
  c.beginPath();
  c.arc(24, 32, 7, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#eef2ff';
  c.textBaseline = 'middle';
  c.fillText(name, 38, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, depthWrite: false }),
  );
  sprite.userData.aspect = width / 64;
  sprite.renderOrder = 2;
  sprite.layers.set(TAG_LAYER);
  return sprite;
}

/**
 * The riders on the road around the player: the real ones on the same
 * route (see world-net), and bots, fewer as real riders come, so the road
 * stays as busy. Bots keep to the player's stretch of road at their own
 * pace for the grade, each placed again out of sight once left behind or
 * gone ahead. Everyone shares the road through the traffic model: in
 * line on the riding line, passing on the left in a smooth S, in the
 * wheel when the way is taken; the player too, and the draft they get
 * from it.
 */
export class Pack {
  readonly object = new THREE.Group();
  /** Riders on the road around the player: fewer on a modest device */
  count = 10;
  private bots: Bot[] = [];
  private readonly remotes = new Map<string, Remote>();
  private readonly traffic = new Traffic();
  private route: IslandRoute | null = null;
  private source: BikeModel | null = null;
  private lookOf: RiderLook | null = null;
  private readonly random: () => number;
  private serial = 0;

  constructor(
    seed: number,
    /** The tarmac's top at a point, else `fallback` (the profile's height) */
    private readonly surface: (
      x: number,
      z: number,
      fallback: number,
    ) => number,
    /** Each rider's meshes as they are built (see WorldRider) */
    private readonly finish?: (mesh: THREE.Mesh) => void,
  ) {
    this.object.name = 'pack';
    this.random = rng(seed + 404);
  }

  /** Where the player rides across the road now, m right of the line */
  playerOffset() {
    return this.traffic.offset('player');
  }

  /** The player's sideways speed, m/s */
  playerDrift() {
    return this.traffic.drift('player');
  }

  /** The drag left to the player by the riders ahead: 1 alone */
  playerDraft() {
    return this.traffic.draft('player');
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
      // The shop's bikes on the road: riders see what they may ride
      helmetStyle: one(HELMET_STYLES),
      frame: one(FRAMES),
      wheels: one(WHEELS),
    };
  }

  /** Bikes of each frame and wheels, built once, copied for each rider */
  private readonly bikes = new Map<string, BikeModel>();

  /**
   * The bike to copy for a look: the player's if it is the same, else one
   * built for its frame and wheels the first time it is needed
   */
  private sourceFor(look: RiderLook, player: BikeModel): BikeModel {
    const mine = this.lookOf;
    if (mine && mine.frame === look.frame && mine.wheels === look.wheels)
      return player;
    const key = `${look.frame}/${look.wheels}`;
    let bike = this.bikes.get(key);
    if (!bike) {
      bike = buildBike(bikeSpecOf(look), 'game');
      this.bikes.set(key, bike);
    }
    return bike;
  }

  private dropRemote(id: string) {
    const remote = this.remotes.get(id);
    if (!remote) return;
    this.object.remove(remote.rider.object, remote.tag);
    remote.rider.dispose();
    remote.tag.material.map?.dispose();
    remote.tag.material.dispose();
    this.remotes.delete(id);
  }

  /** Riders are dressed again: the player's look changed */
  reset() {
    for (const bot of this.bots) bot.rider?.dispose();
    for (const id of [...this.remotes.keys()]) this.dropRemote(id);
    this.object.clear();
    this.bots = [];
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

  private place(bot: Bot, player: number, ahead: boolean) {
    const [near, far] = RESPAWN;
    const gap = near + this.random() * (far - near);
    bot.distance = player + (ahead ? gap : -gap);
    bot.heading = null;
  }

  /** A rider on the road: placed, turned the way they go, animated */
  private draw(
    rider: NpcRider,
    route: IslandRoute,
    id: string,
    distance: number,
    speed: number,
    cadence: number,
    heading: number | null,
    dtS: number,
  ): number {
    const at = poseOnRoute(route, distance);
    const offset = this.traffic.offset(id);
    // Across the riding line; turned a little the way they drift
    const nx = -Math.sin(at.heading);
    const nz = Math.cos(at.heading);
    const steer = Math.atan2(this.traffic.drift(id), Math.max(1.5, speed));
    const want = at.heading + steer;
    let turned = heading ?? want;
    let turn = want - turned;
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    turned += turn * (1 - Math.exp(-dtS * 12));
    const px = at.x + nx * offset;
    const pz = at.z + nz * offset;
    rider.object.position.set(px, this.surface(px, pz, at.y), pz);
    // Leaning into the S, a little, as a bike changing lanes does
    const lean = -steer * 0.5;
    rider.object.rotation.set(lean, -turned, Math.atan(at.grade), 'YZX');
    rider.update(
      dtS,
      at.grade < -0.04 && speed > 13 ? 0 : cadence,
      speed,
      at.grade,
    );
    return turned;
  }

  /**
   * A frame: the real riders where the network says, each bot on at its
   * pace for the grade under it, the road shared. `source` is the player's
   * bike, copied for the others once it is the game's (see WorldRider)
   */
  update(
    dtS: number,
    route: IslandRoute,
    playerDistance: number,
    playerSpeed: number,
    look: RiderLook,
    source: BikeModel | null,
    others: RemoteRider[] = [],
    camera: THREE.Camera | null = null,
  ) {
    if (!source) return;
    if (source !== this.source || look !== this.lookOf) {
      this.reset();
      this.source = source;
      this.lookOf = look;
    }
    if (route !== this.route) {
      for (const bot of this.bots) bot.rider?.dispose();
      for (const id of [...this.remotes.keys()]) this.dropRemote(id);
      this.bots = [];
      this.object.clear();
      this.route = route;
    }
    const length = route.points[route.points.length - 1].distanceM;
    this.traffic.setLap(route.loop ? length : null);
    // The real riders near, folded onto the player's lap
    const near = others
      .map((other) => {
        let distance = other.distance;
        if (route.loop) {
          const d = distance - playerDistance;
          distance = playerDistance + d - Math.round(d / length) * length;
        }
        return { ...other, distance };
      })
      .filter((other) => Math.abs(other.distance - playerDistance) < REACH);

    // Bots for the rest of the road's riders
    const wanted = Math.max(0, this.count - near.length);
    while (this.bots.length > wanted) {
      const bot = this.bots.pop()!;
      if (bot.rider) {
        this.object.remove(bot.rider.object);
        bot.rider.dispose();
      }
    }
    while (this.bots.length < wanted) {
      // Some ride two abreast, chatting: the second beside the first
      const pair =
        this.bots.length > 0 && this.bots.length % 4 === 1
          ? this.bots[this.bots.length - 1]
          : null;
      const pace = pair ? pair.pace : this.paceNear(playerSpeed);
      this.bots.push({
        id: `bot-${(this.serial += 1)}`,
        rider: null,
        look: this.lookFor(look),
        distance: pair
          ? pair.distance + (this.random() - 0.5) * 0.6
          : playerDistance - 120 + this.random() * 330,
        home: pair ? pair.home - 1.05 : 0,
        pace,
        cadence: 78 + this.random() * 18,
        speed: pace,
        heading: null,
      });
    }

    // The road shared
    const riders: TrafficRider[] = [
      {
        id: 'player',
        kind: 'player',
        distance: playerDistance,
        speed: playerSpeed,
        home: 0,
      },
      ...near.map((other): TrafficRider => ({
        id: other.id,
        kind: 'remote',
        distance: other.distance,
        speed: other.speed,
        home: 0,
      })),
      ...this.bots.map((bot): TrafficRider => ({
        id: bot.id,
        kind: 'bot',
        distance: bot.distance,
        speed: bot.speed,
        home: bot.home,
      })),
    ];
    this.traffic.update(riders, dtS);

    for (const bot of this.bots) {
      const pose = poseOnRoute(route, bot.distance);
      const target = Math.min(
        speedOnGrade(bot.pace, pose.grade),
        this.traffic.cap(bot.id),
      );
      bot.speed += (target - bot.speed) * (1 - Math.exp(-dtS * 1.2));
      bot.distance += bot.speed * dtS;
      // Out of the route's end, or too far from the player: back into the
      // world out of sight, behind if faster than the player, else ahead
      const off = bot.distance - playerDistance;
      const ended =
        !route.loop && (bot.distance > length - 5 || bot.distance < 0);
      if (Math.abs(off) > REACH || ended) {
        bot.pace = this.paceNear(playerSpeed);
        bot.speed = bot.pace;
        const slower = bot.pace <= playerSpeed || playerSpeed < 1;
        const room = route.loop || playerDistance + RESPAWN[1] < length;
        this.place(bot, playerDistance, slower && room);
        if (!route.loop)
          bot.distance = Math.min(length - 10, Math.max(0, bot.distance));
      }
      const shown = Math.abs(bot.distance - playerDistance) < SHOWN;
      if (!shown) {
        if (bot.rider) bot.rider.object.visible = false;
        continue;
      }
      if (!bot.rider) {
        bot.rider = new NpcRider(
          bot.look,
          this.sourceFor(bot.look, source),
          this.random() * 6.28,
          this.finish,
        );
        this.object.add(bot.rider.object);
      }
      bot.rider.object.visible = true;
      bot.heading = this.draw(
        bot.rider,
        route,
        bot.id,
        bot.distance,
        bot.speed,
        bot.cadence,
        bot.heading,
        dtS,
      );
    }

    // The real riders: made as they come, gone as they go
    const present = new Set(near.map((other) => other.id));
    for (const id of [...this.remotes.keys()])
      if (!present.has(id)) this.dropRemote(id);
    for (const other of near) {
      let remote = this.remotes.get(other.id);
      if (remote && remote.look !== other.look) {
        this.dropRemote(other.id);
        remote = undefined;
      }
      if (!remote) {
        remote = {
          rider: new NpcRider(
            other.look,
            this.sourceFor(other.look, source),
            this.random() * 6.28,
            this.finish,
          ),
          tag: nameTag(other.name),
          look: other.look,
          heading: null,
        };
        this.object.add(remote.rider.object, remote.tag);
        this.remotes.set(other.id, remote);
      }
      const shown = Math.abs(other.distance - playerDistance) < SHOWN;
      remote.rider.object.visible = shown;
      if (!shown) {
        remote.tag.visible = false;
        continue;
      }
      remote.heading = this.draw(
        remote.rider,
        route,
        other.id,
        other.distance,
        other.speed,
        other.cadence,
        remote.heading,
        dtS,
      );
      // The name over the head, as large on the screen near or far
      const head = remote.rider.object.position;
      const away = camera ? camera.position.distanceTo(head) : 20;
      remote.tag.visible = away < TAGGED;
      const size = 0.32 + away * 0.018;
      remote.tag.scale.set(size * remote.tag.userData.aspect, size, 1);
      remote.tag.position.set(head.x, head.y + 2.05 + size * 0.4, head.z);
      // Faded out far off, and right beside the camera, where it would
      // float over the screen
      remote.tag.material.opacity = Math.min(
        1 - Math.max(0, (away - 80) / 30),
        Math.max(0, (away - 4) / 4),
      );
    }
  }

  /** How many riders are drawn now */
  drawn() {
    return (
      this.bots.filter((bot) => bot.rider?.object.visible).length +
      [...this.remotes.values()].filter((r) => r.rider.object.visible).length
    );
  }

  dispose() {
    this.reset();
    for (const bike of this.bikes.values()) bike.dispose();
    this.bikes.clear();
  }
}
