import { z } from 'zod';

import { SPORT_TYPE } from '../../misc';

// Browsers and Node both have URL; the lib's types include neither
declare const URL: new (input: string) => {
  protocol: string;
  hostname: string;
};

/** Query parameters: URLSearchParams in the browser */
interface QueryParams {
  get(name: string): string | null;
  getAll(name: string): string[];
}

export const MAX_COMPETITION_LINKS = 10;
/** Links an "Add to OpenAthlete" link may carry; the athlete adds the rest */
export const MAX_IMPORTED_COMPETITION_LINKS = 5;

// Control characters (line breaks included) never belong in a label
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const cleanText = (value: string) =>
  value.replace(CONTROL_CHARACTERS, ' ').trim();

/** An https URL with a host: no javascript:, data:, mailto: or plain http */
export const httpsUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !!url.hostname;
    } catch {
      return false;
    }
  }, 'An https URL');

/** A link of a race: its website, registration, results, route... */
export const competitionLinkSchema = z.object({
  label: z.string().transform(cleanText).pipe(z.string().min(1).max(80)),
  url: httpsUrlSchema,
});
export type CompetitionLink = z.infer<typeof competitionLinkSchema>;

export const competitionLinksSchema = z
  .array(competitionLinkSchema)
  .max(MAX_COMPETITION_LINKS);

/** Who sent a race: a short slug the sending site chooses */
export const competitionSourceSchema = z.string().regex(/^[a-z0-9-]{1,50}$/);
/** The race's id on the sending site */
export const competitionExternalIdSchema = z
  .string()
  .transform(cleanText)
  .pipe(z.string().min(1).max(100));

/** What a race has besides its goals, on create and update */
export const competitionDetailsSchema = z.object({
  links: competitionLinksSchema.optional(),
  locationName: z
    .string()
    .transform(cleanText)
    .pipe(z.string().max(200))
    .optional()
    .nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  source: competitionSourceSchema.optional().nullable(),
  externalId: competitionExternalIdSchema.optional().nullable(),
});

/** A race found by its sending site and id, for one athlete */
export const competitionByRefQuerySchema = z.object({
  source: competitionSourceSchema,
  ref: competitionExternalIdSchema,
  athleteId: z.coerce.number().int().positive().optional(),
});
export type CompetitionByRefQuery = z.infer<typeof competitionByRefQuerySchema>;

/**
 * A race another site offers to add, read from the query string of
 * /add-competition. Nothing is written from it: it fills the form the
 * athlete checks and saves.
 */
export interface AddCompetitionRequest {
  name: string;
  /** YYYY-MM-DD, local to the athlete */
  date: string;
  /** HH:mm, local to the athlete */
  time?: string;
  sport?: SPORT_TYPE;
  /** Meters */
  distance?: number;
  /** Meters */
  elevation?: number;
  location?: string;
  links: CompetitionLink[];
  source?: string;
  ref?: string;
}

const isCalendarDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const optional = <T extends z.ZodTypeAny>(schema: T, value: string | null) => {
  if (value === null) return undefined;
  const parsed = schema.safeParse(value);
  return parsed.success ? (parsed.data as z.infer<T>) : undefined;
};

const metersSchema = (max: number) =>
  z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .transform(Number)
    .pipe(z.number().positive().max(max));

/** `label|url`, cut at the first "|"; a bare URL is labelled by its host */
export function parseCompetitionLinkParam(
  value: string,
): CompetitionLink | null {
  const cut = value.indexOf('|');
  const url = (cut === -1 ? value : value.slice(cut + 1)).trim();
  let label = cut === -1 ? '' : value.slice(0, cut);
  if (!label.trim()) {
    try {
      label = new URL(url).hostname;
    } catch {
      return null;
    }
  }
  const parsed = competitionLinkSchema.safeParse({ label, url });
  return parsed.success ? parsed.data : null;
}

/**
 * Reads an "Add to OpenAthlete" link. Name and date are required (null
 * without them); any other invalid parameter is dropped, never blocking.
 */
export function parseAddCompetitionParams(
  params: QueryParams,
): AddCompetitionRequest | null {
  const name = cleanText(params.get('name') ?? '').slice(0, 100);
  const date = params.get('date') ?? '';
  if (!name || !isCalendarDate(date)) return null;

  const links = params
    .getAll('link')
    .map(parseCompetitionLinkParam)
    .filter((link): link is CompetitionLink => link !== null)
    .slice(0, MAX_IMPORTED_COMPETITION_LINKS);

  const request: AddCompetitionRequest = {
    name,
    date,
    time: optional(
      z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      params.get('time'),
    ),
    sport: optional(z.nativeEnum(SPORT_TYPE), params.get('sport')),
    distance: optional(metersSchema(1_000_000), params.get('distance')),
    elevation: optional(metersSchema(30_000), params.get('elevation')),
    location: optional(
      z.string().transform(cleanText).pipe(z.string().min(1).max(200)),
      params.get('location'),
    ),
    links,
    source: optional(competitionSourceSchema, params.get('source')),
    ref: optional(competitionExternalIdSchema, params.get('ref')),
  };
  // Leaves out what was absent or dropped, for a clean stored request
  return Object.fromEntries(
    Object.entries(request).filter(([, value]) => value !== undefined),
  ) as unknown as AddCompetitionRequest;
}

/** The stored form of a request, checked again when read back */
export const addCompetitionRequestSchema: z.ZodType<AddCompetitionRequest> =
  z.object({
    name: z.string().min(1).max(100),
    date: z.string().refine(isCalendarDate),
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
    sport: z.nativeEnum(SPORT_TYPE).optional(),
    distance: z.number().positive().max(1_000_000).optional(),
    elevation: z.number().positive().max(30_000).optional(),
    location: z.string().min(1).max(200).optional(),
    links: z.array(competitionLinkSchema).max(MAX_IMPORTED_COMPETITION_LINKS),
    source: competitionSourceSchema.optional(),
    ref: competitionExternalIdSchema.optional(),
  });

/** Where a request comes from, to show the athlete: the source or a host */
export function competitionRequestOrigin(
  request: Pick<AddCompetitionRequest, 'links' | 'source'>,
): string | null {
  if (request.links[0]) {
    try {
      return new URL(request.links[0].url).hostname.replace(/^www\./, '');
    } catch {
      // Checked when parsed: unreachable
    }
  }
  return request.source ?? null;
}
