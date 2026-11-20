import { z } from 'zod';

/**
 * OpenAthlete World's progress: Sparks, a cosmetic-only currency earned by
 * effort (never sold), the shop they buy from, a badge per route ridden in
 * full, and segment leaderboards. Shared so the server checks prices and
 * caps with the very numbers the game shows.
 *
 * The economy's pace (after Zwift's Drops, see the World README): the first
 * colours within the first ride, something new every few rides, a few
 * items to save tens of hours for. A price never changes once published.
 */

/** Sparks a minute at 100 % of FTP; proportional, held to 150 % */
export const SPARKS_PER_MINUTE_AT_FTP = 10;
export const SPARKS_MAX_SHARE = 1.5;
/** The most a minute can earn, whatever is claimed */
export const SPARKS_MAX_PER_MINUTE =
  SPARKS_PER_MINUTE_AT_FTP * SPARKS_MAX_SHARE;
/** A credit covers at most this long since the last one, minutes */
export const SPARKS_CREDIT_WINDOW_MIN = 30;
/** A new personal record on a segment */
export const SPARKS_SEGMENT_RECORD = 25;
/** A route ridden in full for the first time: its badge */
export const SPARKS_ROUTE_BADGE = 150;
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
}

const colour = (
  kind: WorldItemKind,
  hex: number,
  price: number,
  dream = false,
): WorldItem => ({
  id: `${kind}:${hex.toString(16).padStart(6, '0')}`,
  kind,
  value: hex,
  price,
  ...(dream && { dream }),
});
const style = (
  kind: WorldItemKind,
  name: string,
  price: number,
  dream = false,
): WorldItem => ({
  id: `${kind}:${name}`,
  kind,
  value: name,
  price,
  ...(dream && { dream }),
});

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
  colour('jersey', 0xd4af37, 2500, true),
  style('design', 'plain', 0),
  style('design', 'band', 0),
  style('design', 'stripes', 250),
  style('design', 'sash', 300),
  style('design', 'hoops', 350),
  style('design', 'dots', 400),
  style('design', 'gradient', 500),
  style('design', 'panels', 600),
  // Helmets
  colour('helmet', 0xf4f4f0, 0),
  colour('helmet', 0x16171c, 0),
  colour('helmet', 0x13205f, 0),
  colour('helmet', 0x6ec1fc, 70),
  colour('helmet', 0x4cffa9, 70),
  colour('helmet', 0xff8c5c, 70),
  colour('helmet', 0xe2432f, 90),
  colour('helmet', 0xd4af37, 900, true),
  style('helmetStyle', 'road', 0),
  style('helmetStyle', 'classic', 400),
  style('helmetStyle', 'aero', 600),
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
  colour('bike', 0xd4af37, 6000, true),
  style('frame', 'aero', 0),
  style('frame', 'endurance', 1500),
  style('frame', 'classic', 2500),
  style('frame', 'gravel', 3000),
  style('frame', 'climber', 4000, true),
  style('wheels', 'deep', 0),
  style('wheels', 'shallow', 700),
  style('wheels', 'mid', 900),
  style('wheels', 'spoked', 1200),
  style('wheels', 'disc', 3500, true),
];

export const worldItem = (id: string) =>
  WORLD_CATALOGUE.find((item) => item.id === id) ?? null;

/** A segment's id: its kind, its road, the way it is ridden, its rank on the road */
export const WORLD_SEGMENT_ID = /^(sprint|climb):[a-z0-9-]{1,40}:[fr]:\d{1,2}$/;

export const worldCreditDtoSchema = z.object({
  sparks: z.number().int().min(0).max(1000),
});
export type WorldCreditDto = z.infer<typeof worldCreditDtoSchema>;

export const worldEffortDtoSchema = z.object({
  segmentId: z.string().regex(WORLD_SEGMENT_ID),
  timeMs: z.number().int().min(3000).max(3_600_000),
  distanceM: z.number().min(50).max(20000),
  gainM: z.number().min(-50).max(2000),
  avgPowerW: z.number().min(0).max(2500).nullable(),
});
export type WorldEffortDto = z.infer<typeof worldEffortDtoSchema>;

export const worldBadgeDtoSchema = z.object({
  routeId: z.string().min(1).max(40),
  /** m ridden and s it took, for the server's sense check */
  distanceM: z.number().min(0).max(1_000_000),
  movingS: z.number().min(0).max(86_400),
  /** The route's length, m */
  lengthM: z.number().min(100).max(1_000_000),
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

export interface WorldProgress {
  /** False until the first visit set up the wallet */
  started: boolean;
  sparks: number;
  lifetime: number;
  owned: string[];
  badges: { routeId: string; earnedAt: string }[];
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
}
