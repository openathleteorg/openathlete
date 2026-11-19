import type { Surroundings } from '../ambience';
import type { RiderLook } from '../rider/look';

/** Where the rider is, as the ride loop tells the renderer each frame */
export interface RiderView {
  distanceM: number;
  speedMs: number;
  cadenceRpm: number;
  grade: number;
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
  /** Frames per second, averaged, for the dev panel */
  fps: number;
}
