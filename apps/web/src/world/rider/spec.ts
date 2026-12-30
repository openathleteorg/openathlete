import type * as THREE from 'three';

import type { Standing } from './people';

/**
 * What a rider and a bike are made of: every choice a player can make in
 * the garage, as plain data. The garage edits these, the island builds
 * from them, and they travel with a rider in multiplayer.
 *
 * Colours are sRGB hex numbers.
 */

export type JerseyPattern =
  | 'plain'
  | 'band'
  | 'stripes'
  | 'hoops'
  | 'sash'
  | 'gradient'
  | 'dots'
  | 'panels';

export type HairStyle =
  'bald' | 'buzz' | 'short' | 'messy' | 'ponytail' | 'bun' | 'long' | 'curly';

export type FacialHair = 'none' | 'stubble' | 'moustache' | 'beard';
export type HelmetStyle = 'road' | 'aero' | 'classic' | 'none';
export type GlassesStyle = 'none' | 'wrap' | 'round' | 'shield';
export type SockLength = 'low' | 'mid' | 'high';
export type ShortsStyle = 'bib' | 'shorts' | 'knickers';

export interface RiderSpec {
  /** Body: 0 slim to 1 sturdy */
  build: number;
  /** Height in m, 1.55 to 1.95 */
  height: number;
  skin: number;
  /** Face shape, eyes, nose, mouth: an index into the rider's own variants */
  face: number;
  eyes: number;
  hair: { style: HairStyle; colour: number };
  facialHair: FacialHair;
  helmet: { style: HelmetStyle; colour: number; accent: number };
  glasses: { style: GlassesStyle; frame: number; lens: number };
  jersey: {
    pattern: JerseyPattern;
    primary: number;
    secondary: number;
    accent: number;
    /** Long sleeves */
    long: boolean;
  };
  shorts: { style: ShortsStyle; colour: number; accent: number };
  socks: { length: SockLength; colour: number; accent: number };
  shoes: { colour: number; accent: number; sole: number };
  gloves: { colour: number } | null;
}

export type FrameStyle =
  'aero' | 'climber' | 'endurance' | 'classic' | 'gravel';
export type WheelStyle = 'shallow' | 'mid' | 'deep' | 'disc' | 'spoked';
/** slick: no tread; file: fine file tread; tread: road with sipes; gravel: knobs */
export type TyreStyle = 'slick' | 'file' | 'tread' | 'gravel';

export interface BikeSpec {
  frame: FrameStyle;
  frameColour: number;
  accent: number;
  /** Paint finish: 0 matte to 1 gloss */
  gloss: number;
  wheels: WheelStyle;
  rimColour: number;
  tyre: TyreStyle;
  /** Tyre width in mm: 23 to 45 */
  tyreWidth: number;
  /** Tan or black sidewalls */
  tanWall: boolean;
  barTape: number;
  saddle: number;
  /** Frame size: where the rider's contact points are follows from it */
  size: 'S' | 'M' | 'L';
}

/**
 * Where a bike meets its rider, in the bike's own frame: the bike points
 * along +x, its wheels stand on y = 0, its middle plane is z = 0. The
 * rider is posed from these points (hips over the saddle, hands on the
 * hoods, feet on the pedals).
 */
export interface BikeFit {
  /** Top of the saddle, where the sit bones rest */
  saddle: THREE.Vector3;
  /** The brake hoods, left (z > 0) and right */
  hoods: [THREE.Vector3, THREE.Vector3];
  /** The drops, for a lower position */
  drops: [THREE.Vector3, THREE.Vector3];
  /**
   * Where each hand holds the bar, left and right, for each way of holding
   * it: the bar's axis there, a point on it under the hand's middle, its
   * radius (the hoods' bodies count as one), and which way the back of the
   * hand faces when held naturally
   */
  grips?: Record<'hoods' | 'tops' | 'drops', [Grip, Grip]>;
  bottomBracket: THREE.Vector3;
  crankLength: number;
  /** Half the distance between the pedals' centres (the Q-factor), m */
  pedalOffset: number;
  wheelRadius: number;
}

/** A piece of the bar a hand holds (see BikeFit.grips) */
export interface Grip {
  centre: THREE.Vector3;
  /** Along the bar, unit */
  axis: THREE.Vector3;
  radius: number;
  /** Out of the back of the hand, roughly: up off the hoods and the tops,
   * up and out on the drops */
  back: THREE.Vector3;
}

/** A built bike: its object, its fit, and the moving parts */
export interface BikeModel {
  object: THREE.Group;
  fit: BikeFit;
  /**
   * Turns the cranks (rad, 0 = right crank forward, horizontal), the pedals
   * pitched as given, left and right (see RiderModel.pedalPitch)
   */
  setCrank(angle: number, pitch?: [number, number]): void;
  /** Turns the wheels by this angle, rad */
  setWheels(angle: number): void;
  /** Repaints the frame in another colour, without rebuilding it */
  setFrameColour(hex: number): void;
  dispose(): void;
}

/**
 * How a rider sits on the bike: hands on the hoods; on the tops, sitting
 * up; down on the drops, tucked low; out of the saddle on the hoods, as on
 * a climb; out of the saddle on the drops, sprinting
 */
export type Posture = 'hoods' | 'tops' | 'aero' | 'climb' | 'sprint';

/** A built rider, posed on a bike */
export interface RiderModel {
  object: THREE.Group;
  /** Resolves once the hair, read apart, is on: only a still picture waits */
  ready: Promise<void>;
  /** Puts the hands, hips and feet on this bike's contact points */
  mount(fit: BikeFit): void;
  /**
   * Poses the rider for a crank angle (rad, as BikeModel.setCrank), with a
   * little life: breathing, a slight sway with the effort, the head
   * turning now and then. `effort` 0 cruising to 1 sprinting. The bike
   * tips from side to side under the rider: `object` is tilted by as much
   * (its rotation.x), and the bike must be too
   */
  pose(crank: number, dtS: number, effort?: number): void;
  /** Moves to a posture over the next second or two, or at once */
  setPosture(posture: Posture, instant?: boolean): void;
  /** The pedals' pitch for a crank angle in this pose, left and right, rad */
  pedalPitch(crank: number): [number, number];
  /**
   * Off the bike, on foot (see anatomy's standing): for the figures by the
   * road. Undone by the next pose on the bike
   */
  stand(kind: Standing): void;
  dispose(): void;
}

export const DEFAULT_RIDER: RiderSpec = {
  build: 0.45,
  height: 1.78,
  skin: 0xdcbaa0,
  face: 0,
  eyes: 0x5a4632,
  hair: { style: 'short', colour: 0x4a3222 },
  facialHair: 'none',
  helmet: { style: 'road', colour: 0xf4f4f0, accent: 0x6ec1fc },
  glasses: { style: 'wrap', frame: 0x1c1d22, lens: 0x3a8fd8 },
  jersey: {
    pattern: 'band',
    primary: 0x13205f,
    secondary: 0x6ec1fc,
    accent: 0xff8c5c,
    long: false,
  },
  shorts: { style: 'bib', colour: 0x16171c, accent: 0x6ec1fc },
  socks: { length: 'mid', colour: 0xf6f4ee, accent: 0x13205f },
  shoes: { colour: 0xf6f4ee, accent: 0x13205f, sole: 0x1c1d22 },
  gloves: { colour: 0x16171c },
};

export const DEFAULT_BIKE: BikeSpec = {
  frame: 'aero',
  frameColour: 0x13205f,
  accent: 0x4cffa9,
  gloss: 0.8,
  wheels: 'deep',
  rimColour: 0x1c1d22,
  tyre: 'file',
  tyreWidth: 28,
  tanWall: false,
  barTape: 0x1c1d22,
  saddle: 0x1c1d22,
  size: 'M',
};
