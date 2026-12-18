import { z } from 'zod';

/**
 * OpenAthlete World's riders seeing each other: the wire format of the
 * `/world` socket namespace. Kept compact (arrays, not objects): a rider
 * sends a few of these a minute (see the dead reckoning in the web app's
 * world-net), and gets one snapshot a tick for everyone on the route.
 */

/** How often the server sends a route's riders their snapshot, ms */
export const WORLD_TICK_MS = 500;
/** A rider is dropped after this long without a word, ms */
export const WORLD_SILENCE_MS = 15000;
/** The least time between two states the server takes from a rider, ms */
export const WORLD_MIN_SEND_MS = 150;

/**
 * The rider's look, opaque to the server: a few dozen named strings,
 * numbers and booleans, read by the web app's own schema
 */
export const worldLookSchema = z
  .record(
    z.string().max(24),
    z.union([z.string().max(40), z.number().finite(), z.boolean()]),
  )
  .refine((look) => Object.keys(look).length <= 40);

export const worldJoinDtoSchema = z.object({
  routeId: z.string().min(1).max(40),
  look: worldLookSchema,
});
export type WorldJoinDto = z.infer<typeof worldJoinDtoSchema>;

/** The rider's state: [distance m, speed m/s, power W, cadence rpm] */
export const worldStateDtoSchema = z.tuple([
  z.number().finite().min(0).max(1e6),
  z.number().finite().min(0).max(40),
  z.number().finite().min(0).max(3000),
  z.number().finite().min(0).max(250),
]);
export type WorldStateDto = z.infer<typeof worldStateDtoSchema>;

/** Who a rider is: shown on their name tag */
export interface WorldProfile {
  id: string;
  /** First name and the initial of the last */
  name: string;
  look: z.infer<typeof worldLookSchema>;
}

/**
 * One rider in a snapshot: [id, distance m, speed m/s, power W, cadence
 * rpm, age ms]. The age is how long before the snapshot the state was
 * sent: the receiver carries the rider on that much further
 */
export type WorldEntry = [string, number, number, number, number, number];

export interface WorldSnapshot {
  riders: WorldEntry[];
  /** Profiles of riders new to the route, and of each again now and then */
  profiles?: WorldProfile[];
  /** Riders gone since the last snapshot */
  left?: string[];
}
