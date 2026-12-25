import * as THREE from 'three';

import { type Life, footPitch } from './anatomy';

/**
 * How a rider moves with the stroke. Everything follows the crank (0 = the
 * right pedal forward, turning forward = down), so it keeps time at any
 * cadence and stops with the legs. A leg pushes hardest a little past the
 * horizontal: the bike goes over away from it, the body over it, and the
 * hip on its side drops with the pedal.
 */
export interface Stroke {
  crank: number;
  /** 0 cruising to 1 flat out */
  effort: number;
  /** 0 seated to 1 out of the saddle */
  stand: number;
  /** 0 freewheeling to 1 pedalling */
  turning: number;
  /** Seconds ridden, and breaths taken: the slow life on top */
  time: number;
  breaths: number;
  /** The body's scale (see Proportions) */
  s: number;
}

/** The foot's pitch for a pedal's angle: pedalling, or level freewheeling */
export const footOf =
  ({ stand, turning }: Pick<Stroke, 'stand' | 'turning'>) =>
  (angle: number) =>
    THREE.MathUtils.lerp(-0.1, footPitch(angle, stand), turning);

export function strokeLife(stroke: Stroke): Life {
  const { crank, effort: e, stand, turning, time, breaths, s } = stroke;
  /** + the right leg pushing, − the left */
  const push = Math.cos(crank - 0.55);
  /** Twice a turn: + between two pushes, − in the middle of each */
  const beat = -Math.cos(2 * (crank - 0.6));
  // No two strokes quite alike
  const k = turning * (1 + 0.16 * Math.sin(time * 0.9) * Math.sin(time * 0.37));
  const flat = THREE.MathUtils.clamp((e - 0.7) / 0.3, 0, 1);
  // Freewheeling, the weight shifts slowly instead
  const idle = (1 - turning) * Math.sin(time * 0.8) * Math.sin(time * 0.23);
  // A look down at the computer now and then; aside too, when not flat out
  const down = Math.pow(Math.max(0, Math.sin(time * 0.24 + 2.2)), 14);
  return {
    lean: k * push * (0.006 + 0.014 * e * e + (0.085 + 0.06 * flat) * stand),
    rock: -k * Math.sin(crank - 0.25) * (0.024 + 0.022 * e + 0.035 * stand),
    roll: -k * push * (0.008 + 0.03 * e * e) * (1 - 0.6 * stand) + 0.022 * idle,
    twist: k * push * (0.012 + 0.025 * e + 0.03 * stand),
    breath: 0.004 * s * (0.6 + e) * Math.sin(breaths * Math.PI * 2),
    look:
      0.24 *
      (1 - e * 0.8) *
      Math.sin(time * 0.31) *
      Math.pow(Math.max(0, Math.sin(time * 0.13)), 3),
    dig: 0.1 * e + 0.018 * k * stand * beat,
    bob: k * s * beat * (0.0022 + 0.002 * e + (0.012 + 0.006 * flat) * stand),
    sway: -k * s * push * (0.003 + 0.004 * e + 0.02 * stand) + 0.012 * s * idle,
    surge: k * s * Math.cos(2 * crank) * (0.0015 + 0.009 * stand),
    pull: k * s * push * (0.004 + 0.004 * e + 0.008 * stand),
    nod: 0.014 * k * (0.5 + e) * beat - 0.24 * down * (1 - e * 0.7),
    foot: footOf(stroke),
  };
}
