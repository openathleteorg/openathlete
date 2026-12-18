import type { Prisma } from '@openathlete/database';

/** Reserved by RFC 2606: no mail to it is ever delivered */
const DEMO_EMAIL_DOMAIN = 'demo.invalid';

export function demoEmail(token: string): string {
  return `demo-${token}@${DEMO_EMAIL_DOMAIN}`;
}

/** The address of a demo athlete, which no email goes to */
export function isDemoEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
}

/**
 * A demo athlete's address is a placeholder: it never reaches a screen, and
 * `demoOwnerId` tells the app to show a Demo badge instead (old app versions
 * then show nothing).
 */
export function withoutDemoEmail<
  T extends { email: string; demoOwnerId: number | null },
>(user: T): T {
  return user.demoOwnerId === null ? user : { ...user, email: '' };
}

/**
 * Links to real athletes only: a demo athlete counts in no limit, no
 * statistic and no email.
 */
export const REAL_ATHLETE_LINK = {
  athlete: { user: { demoOwnerId: null } },
} satisfies Prisma.CoachAthleteWhereInput;
