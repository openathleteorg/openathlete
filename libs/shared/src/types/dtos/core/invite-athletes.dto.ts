import { z } from 'zod';

/** Addresses one bulk invitation may hold, once duplicates are merged */
export const MAX_BULK_INVITATIONS = 50;

/** Longest address accepted (RFC 5321) */
const MAX_EMAIL_LENGTH = 254;

/** A coach can send an open invitation again this long after its last email */
export const INVITATION_RESEND_EVERY_DAYS = 3;
export const INVITATION_RESENT_RECENTLY = 'INVITATION_RESENT_RECENTLY';

/** When the coach can send an open invitation again; in the past: now */
export const invitationResendableAt = (invitation: {
  createdAt: string | Date;
  remindedAt?: string | Date | null;
}) =>
  new Date(
    new Date(invitation.remindedAt ?? invitation.createdAt).getTime() +
      INVITATION_RESEND_EVERY_DAYS * 24 * 3_600_000,
  );

/** What became of one address of a bulk invitation */
export const INVITE_ATHLETE_RESULT = {
  /** The email went out */
  INVITED: 'INVITED',
  /** The athlete is already coached by the user */
  ALREADY_LINKED: 'ALREADY_LINKED',
  /** An invitation to this address is still open: nothing was re-sent */
  ALREADY_INVITED: 'ALREADY_INVITED',
  /** The user's own address */
  SELF: 'SELF',
  /** The coach may take no more athletes; nothing was sent */
  ATHLETE_LIMIT_REACHED: 'ATHLETE_LIMIT_REACHED',
  /** Not an email address */
  INVALID: 'INVALID',
  /** Anything else: the address may be tried again */
  ERROR: 'ERROR',
} as const;

export type InviteAthleteResult =
  (typeof INVITE_ATHLETE_RESULT)[keyof typeof INVITE_ATHLETE_RESULT];

const isEmail = (value: string) => z.string().email().safeParse(value).success;

/** Trimmed and lowercased: the form invitations are stored in */
export const normalizeEmail = (value: string) => value.trim().toLowerCase();

/**
 * Body of a bulk invitation. Addresses are trimmed, lowercased and merged;
 * one that is not an email comes back as INVALID rather than refusing the
 * whole list.
 */
export const inviteAthletesSchema = z.object({
  emails: z
    .array(z.string().max(MAX_EMAIL_LENGTH))
    .min(1)
    // Room for duplicates, which are merged before the limit applies
    .max(MAX_BULK_INVITATIONS * 2)
    .transform((emails) => [
      ...new Set(emails.map(normalizeEmail).filter(Boolean)),
    ])
    .refine((emails) => emails.length >= 1, { message: 'No address' })
    .refine((emails) => emails.length <= MAX_BULK_INVITATIONS, {
      message: `At most ${MAX_BULK_INVITATIONS} addresses`,
    }),
});

export type InviteAthletesDto = z.input<typeof inviteAthletesSchema>;

export interface InviteAthletesResponseDto {
  /** One per distinct address, in the order sent */
  results: Array<{ email: string; result: InviteAthleteResult }>;
  /** How many invitations went out */
  invited: number;
}

export interface ParsedEmailList {
  /** Distinct valid addresses, normalized, in the order pasted */
  valid: string[];
  /** Entries that are not email addresses, as pasted */
  invalid: string[];
  /** Valid addresses pasted more than once, counted once in `valid` */
  duplicates: string[];
}

/**
 * Reads the addresses out of a pasted list: one per line, or separated by
 * commas, semicolons, spaces or tabs, as a spreadsheet column or a CSV gives
 * them. Words without an `@` (names, column headers) are skipped, so a whole
 * row or `Name <address>` can be pasted as is.
 */
export function parseEmailList(text: string): ParsedEmailList {
  const valid: string[] = [];
  const invalid: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();

  for (const raw of text.split(/[\s,;]+/)) {
    // Too long to be an address: never hand it to the trimming patterns,
    // which take quadratic time on a long run of quotes
    if (raw.length > MAX_EMAIL_LENGTH + 16) {
      if (raw.includes('@')) invalid.push(`${raw.slice(0, 40)}…`);
      continue;
    }
    const cell = raw.replace(/^["'(<]+|["')>]+$/g, '').replace(/^mailto:/i, '');
    if (!cell.includes('@')) continue;
    const email = normalizeEmail(cell);
    if (email.length > MAX_EMAIL_LENGTH || !isEmail(email)) {
      invalid.push(cell);
      continue;
    }
    if (seen.has(email)) {
      if (!duplicates.includes(email)) duplicates.push(email);
      continue;
    }
    seen.add(email);
    valid.push(email);
  }

  return { valid, invalid, duplicates };
}

/** Whether a string is an email address the API accepts */
export const isValidInvitationEmail = (value: string) =>
  value.length <= MAX_EMAIL_LENGTH && isEmail(value);
