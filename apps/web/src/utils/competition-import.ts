import type { DialogCreateEventDto } from '@/components/create-event-dialog/utils/event-form-schemas';

import {
  type AddCompetitionRequest,
  type CompetitionEvent,
  EVENT_TYPE,
  SPORT_TYPE,
  addCompetitionRequestSchema,
} from '@openathlete/shared';

/**
 * A race another site offered to add (/add-competition), kept in
 * localStorage through login, sign-up, OIDC and onboarding (another tab
 * included) for an hour; the dashboard then opens it for the athlete to
 * check and save. Nothing is written until they do.
 */
export const COMPETITION_IMPORT_STORAGE_KEY = 'openathlete-pending-competition';
export const COMPETITION_IMPORT_TTL_MS = 60 * 60 * 1000;

export function rememberCompetitionImport(
  request: AddCompetitionRequest,
  now = Date.now(),
) {
  try {
    localStorage.setItem(
      COMPETITION_IMPORT_STORAGE_KEY,
      JSON.stringify({ request, savedAt: now }),
    );
  } catch {
    // Storage blocked: the athlete can open the link again once signed in
  }
}

/** The race waiting to be added, if any and less than an hour old */
export function readPendingCompetitionImport(
  now = Date.now(),
): AddCompetitionRequest | null {
  try {
    const stored = localStorage.getItem(COMPETITION_IMPORT_STORAGE_KEY);
    if (!stored) return null;
    const { request, savedAt } = JSON.parse(stored) as {
      request?: unknown;
      savedAt?: unknown;
    };
    const fresh =
      typeof savedAt === 'number' &&
      savedAt <= now &&
      now - savedAt < COMPETITION_IMPORT_TTL_MS;
    const parsed = addCompetitionRequestSchema.safeParse(request);
    if (fresh && parsed.success) return parsed.data;
    forgetCompetitionImport();
    return null;
  } catch {
    forgetCompetitionImport();
    return null;
  }
}

export function forgetCompetitionImport() {
  try {
    localStorage.removeItem(COMPETITION_IMPORT_STORAGE_KEY);
  } catch {
    // Nothing to forget when storage is blocked
  }
}

/** The dates of the race: its time, or midday so no time zone moves it */
export function competitionStart(request: AddCompetitionRequest): Date {
  const [year, month, day] = request.date.split('-').map(Number);
  const [hours, minutes] = (request.time ?? '12:00').split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes);
}

const HOUR_MS = 3600 * 1000;

/** The event dialog's content for a race another site sent */
export function prefilledCompetition(
  request: AddCompetitionRequest,
): DialogCreateEventDto {
  const startDate = competitionStart(request);
  return {
    type: EVENT_TYPE.COMPETITION,
    name: request.name,
    description: '',
    sport: request.sport ?? SPORT_TYPE.RUNNING,
    startDate,
    endDate: new Date(startDate.getTime() + HOUR_MS),
    goalDistance: request.distance ?? null,
    goalElevationGain: request.elevation ?? null,
    links: request.links,
    locationName: request.location ?? null,
    source: request.source ?? null,
    externalId: request.ref ?? null,
  };
}

/**
 * A race already in the calendar, with what the site sent over it: only the
 * fields it sent change, and the athlete still saves them.
 */
export function withReceivedFields(
  race: CompetitionEvent,
  request: AddCompetitionRequest,
): CompetitionEvent {
  const start = competitionStart(request);
  const length = race.endDate.getTime() - race.startDate.getTime();
  return {
    ...race,
    name: request.name,
    startDate: start,
    endDate: new Date(start.getTime() + length),
    ...(request.sport && { sport: request.sport }),
    ...(request.distance && { goalDistance: request.distance }),
    ...(request.elevation && { goalElevationGain: request.elevation }),
    ...(request.location && {
      locationName: request.location,
      latitude: null,
      longitude: null,
    }),
    ...(request.links.length > 0 && { links: request.links }),
  };
}
