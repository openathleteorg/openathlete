import type { Surroundings } from '../ambience';
import type { GateView } from '../island/render/workout-gates';
import type { RemoteRider } from '../net/world-net';
import type { RiderLook } from '../rider/look';

/** Where the rider is, as the ride loop tells the renderer each frame */
export interface RiderView {
  distanceM: number;
  speedMs: number;
  cadenceRpm: number;
  grade: number;
  /** The real riders on the route (see world-net) */
  others?: RemoteRider[];
  /** The session's changes of step ahead, drawn for this rider only */
  gates?: GateView[];
}

/**
 * What the screens need from a world's renderer: a frame of the ride, the
 * idle orbit before it, the rider's look, the canvas size. The prototype loop and
 * the island both draw through it.
 */
export interface WorldView {
  frame(dtS: number, view: RiderView): void;
  idle(dtS: number, distanceM: number): void;
  setLook(look: RiderLook): void;
  /** What is around the rider now, for the ambience */
  surroundings(): Surroundings;
  setSize(width: number, height: number): void;
  dispose(): void;
  /** The drag left to the player by the riders ahead: 1 riding alone */
  draftFactor?(): number;
  /** Frames per second, averaged, for the dev panel */
  fps: number;
}
