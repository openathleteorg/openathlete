import { z } from 'zod';

import { WORLD_ROUTE_LENGTHS } from './world-catalogue.generated';
import type { WorldCompleted, WorldLevel, WorldWeek } from './world-goals';

/**
 * OpenAthlete World's progress: Sparks, a cosmetic-only currency earned by
 * effort (never sold), the shop they buy from, a badge per route ridden in
 * full, and segment leaderboards. Shared so the server checks prices and
 * caps with the very numbers the game shows.
 *
 * The economy's pace (after Zwift's Drops, see the World README): the first
 * colours within the first ride, something new every week or two for who
 * rides three hours a week, the dream items a goal of one to three months,
 * the whole shop about half a year. A price never changes once published.
 */

/** Sparks a minute at 100 % of FTP; proportional, held to 150 % */
export const SPARKS_PER_MINUTE_AT_FTP = 10;
export const SPARKS_MAX_SHARE = 1.5;
/** The most a minute can earn, whatever is claimed */
export const SPARKS_MAX_PER_MINUTE =
  SPARKS_PER_MINUTE_AT_FTP * SPARKS_MAX_SHARE;
/** A credit covers at most this long since the last one, minutes */
export const SPARKS_CREDIT_WINDOW_MIN = 30;
/** The most riding earns in a day (UTC): over four hours flat out */
export const SPARKS_MAX_PER_DAY = 4000;
/**
 * Riding counts toward the week only where it earned Sparks: at least
 * this many a minute (30 % of FTP), so a bike left standing counts for
 * nothing
 */
export const SPARKS_MIN_PER_RIDING_MINUTE = 3;
/** Without an FTP the rate is held to an endurance ride's: setting one never loses */
export const SPARKS_MAX_PER_MINUTE_NO_FTP = 7;
/** A new personal record on a segment */
export const SPARKS_SEGMENT_RECORD = 25;
/**
 * A record already held pays again only when beaten by this share: riding
 * a first pass slowly to shave it lap after lap earns nothing
 */
export const SPARKS_RECORD_MIN_GAIN = 0.01;

/**
 * A route ridden in full for the first time: its badge, worth more the
 * longer the route (the harbour loop is a quarter of an hour, the three
 * cols an afternoon)
 */
export function routeBadgeSparks(routeId: string): number {
  const km = (WORLD_ROUTE_LENGTHS[routeId] ?? 0) / 1000;
  if (km <= 0) return 0;
  if (km < 10) return 100;
  if (km < 20) return 150;
  if (km < 30) return 250;
  if (km < 45) return 400;
  return 600;
}
/** The first visit: enough for a first colour at once, a win to start */
export const SPARKS_WELCOME = 100;

/** Sparks a minute at a power, for an FTP */
export function sparksPerMinute(powerW: number, ftpW: number): number {
  if (ftpW <= 0 || powerW <= 0) return 0;
  return SPARKS_PER_MINUTE_AT_FTP * Math.min(SPARKS_MAX_SHARE, powerW / ftpW);
}

export const WORLD_ITEM_KINDS = [
  'jersey',
  'design',
  'helmet',
  'helmetStyle',
  'bike',
  'frame',
  'wheels',
] as const;
export type WorldItemKind = (typeof WORLD_ITEM_KINDS)[number];

export interface WorldItem {
  /** `${kind}:${value}`, colours as six hex digits */
  id: string;
  kind: WorldItemKind;
  /** A colour (0xrrggbb) or a style's name */
  value: number | string;
  /** Sparks; 0: everyone has it */
  price: number;
  /** One to save for: shown apart in the shop */
  dream?: boolean;
  /**
   * The level it opens at: before, it cannot be bought; free at a level,
   * it is that level's reward
   */
  level?: number;
}

const colour = (
  kind: WorldItemKind,
  hex: number,
  price: number,
  dream = false,
  level?: number,
): WorldItem => ({
  id: `${kind}:${hex.toString(16).padStart(6, '0')}`,
  kind,
  value: hex,
  price,
  ...(dream && { dream }),
  ...(level && { level }),
});
const style = (
  kind: WorldItemKind,
  name: string,
  price: number,
  dream = false,
  level?: number,
): WorldItem => ({
  id: `${kind}:${name}`,
  kind,
  value: name,
  price,
  ...(dream && { dream }),
  ...(level && { level }),
});
/** Given for reaching a level: free, and only from then on */
const reward = (kind: WorldItemKind, hex: number, level: number) =>
  colour(kind, hex, 0, false, level);

/** Everything the shop holds, in the order it shows them */
export const WORLD_CATALOGUE: WorldItem[] = [
  // Jerseys: the colours, then the cuts
  colour('jersey', 0x2f7fe0, 0),
  colour('jersey', 0x4cffa9, 0),
  colour('jersey', 0x13205f, 0),
  colour('jersey', 0xffffff, 80),
  colour('jersey', 0x16171c, 80),
  colour('jersey', 0xff8c5c, 90),
  colour('jersey', 0xd078f7, 90),
  colour('jersey', 0xffd166, 90),
  colour('jersey', 0xe2432f, 120),
  colour('jersey', 0x1f8a46, 120),
  colour('jersey', 0xff7ab6, 120),
  colour('jersey', 0x00b3a4, 120),
  colour('jersey', 0xd4af37, 3000, true, 15),
  style('design', 'plain', 0),
  style('design', 'band', 0),
  style('design', 'stripes', 250),
  style('design', 'sash', 300),
  style('design', 'hoops', 350),
  style('design', 'dots', 400),
  style('design', 'gradient', 600, false, 6),
  style('design', 'panels', 800, false, 8),
  // Helmets
  colour('helmet', 0xf4f4f0, 0),
  colour('helmet', 0x16171c, 0),
  colour('helmet', 0x13205f, 0),
  colour('helmet', 0x6ec1fc, 70),
  colour('helmet', 0x4cffa9, 70),
  colour('helmet', 0xff8c5c, 70),
  colour('helmet', 0xe2432f, 90),
  colour('helmet', 0xd4af37, 1500, true, 10),
  style('helmetStyle', 'road', 0),
  style('helmetStyle', 'classic', 500),
  style('helmetStyle', 'aero', 1000, false, 10),
  // Bikes: the paint, the frame, the wheels
  colour('bike', 0x13205f, 0),
  colour('bike', 0x16171c, 0),
  colour('bike', 0xf6f4ee, 0),
  colour('bike', 0xe2432f, 100),
  colour('bike', 0x6ec1fc, 100),
  colour('bike', 0xf1c232, 100),
  colour('bike', 0x1f8a46, 140),
  colour('bike', 0xff7ab6, 140),
  colour('bike', 0xd078f7, 140),
  colour('bike', 0xd4af37, 10000, true, 25),
  style('frame', 'aero', 0),
  style('frame', 'endurance', 1500),
  style('frame', 'classic', 2500),
  style('frame', 'gravel', 4000, false, 12),
  style('frame', 'climber', 7000, true, 20),
  style('wheels', 'deep', 0),
  style('wheels', 'shallow', 700),
  style('wheels', 'mid', 1000),
  style('wheels', 'spoked', 1500),
  style('wheels', 'disc', 6000, true, 18),
  // The levels' rewards: colours no Spark buys
  reward('jersey', 0x8b5cff, 2),
  reward('helmet', 0xffd166, 3),
  reward('bike', 0x00b3a4, 4),
  reward('jersey', 0x0b6e4f, 5),
  reward('helmet', 0xff7ab6, 7),
  reward('jersey', 0x7a1f3d, 9),
  reward('bike', 0xff8c5c, 11),
  reward('jersey', 0x3a86ff, 13),
  reward('helmet', 0x8b5cff, 16),
  reward('bike', 0x0b1440, 22),
  reward('jersey', 0xc0c6d6, 30),
  reward('bike', 0xc0c6d6, 40),
  reward('jersey', 0x101010, 50),
];

export const worldItem = (id: string) =>
  WORLD_CATALOGUE.find((item) => item.id === id) ?? null;

/** Open at the rider's level: buyable, or theirs if it is free */
export const unlocked = (item: WorldItem, level: number) =>
  (item.level ?? 0) <= level;

/**
 * A segment's id: its kind, its road, the way it is ridden, its rank on the
 * road, and its version once a new bake of the island has moved it. The
 * times of a version are a leaderboard of their own: a changed segment
 * starts a new one, the old times stay with the old segment
 */
export const WORLD_SEGMENT_ID =
  /^(sprint|climb):[a-z0-9-]{1,40}:[fr]:\d{1,2}(:v\d{1,3})?$/;

/** The id of a version of a segment: the first has none in its id */
export const worldSegmentId = (base: string, version: number) =>
  version > 1 ? `${base}:v${version}` : base;

export const worldCreditDtoSchema = z.object({
  sparks: z.number().int().min(0).max(1000),
  /**
   * What was ridden since the last credit, for the week's challenges: the
   * server holds each to what the time since allows
   */
  ridingS: z.number().min(0).max(3600).default(0),
  distanceM: z.number().min(0).max(100_000).default(0),
  ascentM: z.number().min(0).max(3000).default(0),
});
export type WorldCreditDto = z.infer<typeof worldCreditDtoSchema>;

export const worldEffortDtoSchema = z.object({
  segmentId: z.string().regex(WORLD_SEGMENT_ID),
  timeMs: z.number().int().min(3000).max(3_600_000),
  avgPowerW: z.number().min(0).max(2500).nullable(),
});
export type WorldEffortDto = z.infer<typeof worldEffortDtoSchema>;

export const worldBadgeDtoSchema = z.object({
  routeId: z.string().min(1).max(40),
  /** m ridden and s it took, for the server's sense check */
  distanceM: z.number().min(0).max(1_000_000),
  movingS: z.number().min(0).max(86_400),
});
export type WorldBadgeDto = z.infer<typeof worldBadgeDtoSchema>;

export const worldPurchaseDtoSchema = z.object({
  itemId: z.string().min(1).max(40),
});
export type WorldPurchaseDto = z.infer<typeof worldPurchaseDtoSchema>;

/** The first visit: what the rider already wears is theirs, one per kind */
export const worldStartDtoSchema = z.object({
  wearing: z.array(z.string().min(1).max(40)).max(WORLD_ITEM_KINDS.length),
});
export type WorldStartDto = z.infer<typeof worldStartDtoSchema>;

export const worldLeaderboardQuerySchema = z.object({
  segmentIds: z
    .string()
    .transform((value) => value.split(',').filter(Boolean))
    .pipe(z.array(z.string().regex(WORLD_SEGMENT_ID)).min(1).max(40)),
});

/**
 * The name a rider shows to the others, in place of their first name and
 * the initial of the last: letters, digits and a few signs, or none to go
 * back to the default
 */
export const WORLD_NICKNAME_MAX = 20;
export const worldNameDtoSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(2)
    .max(WORLD_NICKNAME_MAX)
    .regex(/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u)
    .nullable(),
});
export type WorldNameDto = z.infer<typeof worldNameDtoSchema>;

export interface WorldProgress {
  /** False until the first visit set up the wallet */
  started: boolean;
  /** As the other riders see them: on the road and the leaderboards */
  name: string;
  /** Their own choice of name, when they made one */
  nickname: string | null;
  sparks: number;
  lifetime: number;
  owned: string[];
  badges: { routeId: string; earnedAt: string }[];
  /** From the lifetime Sparks */
  level: WorldLevel;
  week: WorldWeek;
}

export interface WorldLeaderboardRow {
  rank: number;
  name: string;
  timeMs: number;
  me: boolean;
}

export interface WorldLeaderboard {
  segmentId: string;
  /** Riders with a time */
  riders: number;
  /** Each rider's best, fastest first (up to 500): to place a time live */
  times: number[];
  myBestMs: number | null;
  myRank: number | null;
  /** The podium, and the riders around the player */
  rows: WorldLeaderboardRow[];
}

export interface WorldEffortResult {
  record: boolean;
  previousBestMs: number | null;
  previousRank: number | null;
  rank: number;
  riders: number;
  sparksAwarded: number;
  sparks: number;
  leaderboard: WorldLeaderboard;
  /** Challenges this effort completed, already paid */
  completed: WorldCompleted[];
}

export interface WorldBadgeResult {
  /** False when the route's badge was already won */
  earned: boolean;
  sparksAwarded: number;
  sparks: number;
}

export interface WorldCreditResult {
  credited: number;
  sparks: number;
  lifetime: number;
  /** The week's goal and challenges this riding completed, already paid */
  completed: WorldCompleted[];
}

/** A ride sent to the rider's Strava: its name there (the file is a part) */
export const worldStravaUploadDtoSchema = z.object({
  name: z.string().trim().min(1).max(100),
});
export type WorldStravaUploadDto = z.infer<typeof worldStravaUploadDtoSchema>;
