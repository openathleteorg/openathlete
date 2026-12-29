import { z } from 'zod';

import {
  ClubRole,
  ConnectorProvider,
  InvitationStatus,
  MigrationSource,
  MigrationStatus,
  TokenType,
} from '@openathlete/database';

import { passwordResetUrl } from 'src/modules/auth/helpers/password-reset-url';
import { AccountDeletionService } from 'src/modules/auth/services/account-deletion.service';
import { TokenService } from 'src/modules/auth/services/token.service';
import { ResendContactsService } from 'src/modules/notification/services/resend-contacts.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { StreamMoverService } from 'src/modules/stored-streams/stream-mover.service';
import { summary } from 'src/modules/stored-streams/stream-storage.scheduler';

export const USAGE = `Usage: openathlete <command>

  list-users                  List the accounts of this instance
  reset-password <email>      Print a link to set a new password (valid 15 minutes)
  change-email <old> <new> --yes
                              Move an account to another email address: same
                              account, same data, same password. Check first
                              that the person reads the new address
  delete-user <email> --yes   Delete an account and all its data, for good
  delete-users --yes          Same for every email read from the standard input,
                              one per line (for waves of fake sign-ups)
  sync-resend-contacts        Add the people who agreed to receive news to the
                              Resend segment (safe to run again)
  garmin-backfill             Ask Garmin to resend the last 30 days of activities
                              of every connected account, with their nights and
                              daily health when metrics import is on (the worker
                              imports them)
  campaign-preview <email>    What this account sees of the support campaign
                              today (banner, letter in the app and by email),
                              and why not when it sees nothing
  grant-offer <email> COACH_PRO --until YYYY-MM-DD --yes
                              Give an account Coach Pro until that day (included),
                              without payment
  grant-offer <email> CLUB --club <id> --until YYYY-MM-DD --yes
                              Give a club this account owns the Club plan until
                              that day: a club that paid by bank transfer
  revoke-offer <email> [--club <id>] --yes
                              Take back what grant-offer gave. Never touches a
                              subscription a store bills
  migration-code <email> --yes
                              Make a personal code for a coach who comes from
                              another platform: half price for the first year of
                              Coach or Coach Pro, once, by this account only
  migration-analyze <id>... [--import] [--source <SOURCE>] [--to-owner] --yes
                              Read these imports' kept files again, once the
                              importer reads more (the worker does it). With
                              --import, an import that reads becomes imported
                              again at once: for imports the athlete already
                              confirmed, what was missing comes over. With
                              --source (TRAININGPEAKS, GARMIN, STRAVA, FILES…),
                              read them as that platform's export. With
                              --to-owner, a library import goes to its
                              uploader's own calendar instead. An import
                              the user handed to the team is released to them,
                              and they get an email once it is ready
  streams status              How many activity recordings PostgreSQL holds in the
                              old column and in the packed table, and the bucket
  streams check --limit <n>   Read n recordings of the bucket again, in both copies
  streams pack --limit <n> --yes
                              Move n recordings out of the old column: to the
                              bucket for activities older than 90 days when there
                              is one, to the packed table otherwise
  streams offload --limit <n> --yes
                              Move n packed recordings of such activities to the
                              bucket (the worker does it every night)
  streams bring-back --limit <n> --yes
                              Move n recordings from the bucket to PostgreSQL`;

export interface CliDeps {
  prisma: PrismaService;
  tokens: TokenService;
  accountDeletion: AccountDeletionService;
  resendContacts: ResendContactsService;
  streams: StreamMoverService;
  appUrl: string;
  /** Writes the address a Stripe customer gets its invoices at */
  setStripeCustomerEmail: (customerId: string, email: string) => Promise<void>;
  /** What an account sees of the support campaign, line by line */
  campaignPreview: (userId: number) => Promise<string[]>;
  /** Queues the analysis of these imports on the worker */
  queueMigrationAnalyses: (
    migrationImportIds: number[],
    thenImport: boolean,
  ) => Promise<void>;
  /** Queues the historical import of these provider accounts */
  queueFullImports: (providerAccountIds: number[]) => Promise<void>;
  /** The whole standard input */
  readInput: () => Promise<string>;
  /**
   * A personal migration code for this account, on its Stripe customer
   * (made when it has none); null on an instance without billing
   */
  migrationCode: (user: {
    userId: number;
    email: string;
  }) => Promise<string | null>;
}

/** Options followed by a value, which is then not a positional argument */
const VALUE_OPTIONS = ['--until', '--club', '--source', '--limit'];

/** The last instant of a YYYY-MM-DD day (UTC); undefined when it is not one */
function endOfDay(day: string | undefined): Date | undefined {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const date = new Date(`${day}T23:59:59.999Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** A job of the worker holds these imports: a second one would race it */
const BUSY: MigrationStatus[] = [
  MigrationStatus.PENDING,
  MigrationStatus.ANALYZING,
  MigrationStatus.IMPORTING,
];

/** How often delete-users reports its progress */
const PROGRESS_EVERY = 500;

/**
 * Administration commands for self-hosted instances, run inside the API
 * container: `docker compose exec api openathlete <command>`.
 *
 * @returns the exit code
 */
export async function runCommand(
  args: string[],
  deps: CliDeps,
  out: (line: string) => void,
): Promise<number> {
  const [command, ...rest] = args;
  const email = rest.find((arg) => !arg.startsWith('--'))?.toLowerCase();

  const findUser = async () => {
    if (!email) {
      out(USAGE);
      return null;
    }
    const user = await deps.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { userId: true, email: true },
    });
    if (!user) out(`No account with the email ${email}`);
    return user;
  };

  const positional = rest.filter(
    (arg, index) =>
      !arg.startsWith('--') && !VALUE_OPTIONS.includes(rest[index - 1]),
  );
  /** The value after an option, e.g. --until 2027-06-30 */
  const option = (name: string): string | undefined => {
    const index = rest.indexOf(name);
    return index === -1 ? undefined : rest[index + 1];
  };

  /** The club --club names, which the account must own */
  const ownedClub = async (user: { userId: number; email: string }) => {
    const clubId = Number(option('--club'));
    if (!Number.isInteger(clubId) || clubId <= 0) {
      out(USAGE);
      return null;
    }
    const club = await deps.prisma.club.findUnique({
      where: { clubId },
      select: {
        clubId: true,
        name: true,
        subscription: { select: { stripeSubscriptionId: true } },
        members: {
          where: { userId: user.userId, role: ClubRole.OWNER },
          select: { userId: true },
        },
      },
    });
    if (!club) {
      out(`No club ${clubId}`);
      return null;
    }
    // Guards against a mistyped id landing on someone else's club
    if (club.members.length === 0) {
      out(`${user.email} does not own ${club.name} (club ${clubId})`);
      return null;
    }
    return club;
  };

  switch (command) {
    case 'list-users': {
      const users = await deps.prisma.user.findMany({
        // A coach's demo athlete is no one's account
        where: { demoOwnerId: null },
        select: {
          userId: true,
          email: true,
          firstName: true,
          lastName: true,
          roles: true,
          createdAt: true,
        },
        orderBy: { userId: 'asc' },
      });
      for (const user of users) {
        out(
          [
            user.userId,
            user.email,
            `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim(),
            user.roles.join(','),
            user.createdAt.toISOString().slice(0, 10),
          ].join('\t'),
        );
      }
      out(`${users.length} account${users.length === 1 ? '' : 's'}`);
      return 0;
    }

    case 'reset-password': {
      const user = await findUser();
      if (!user) return 1;
      const token = await deps.tokens.createToken(
        { userId: user.userId },
        TokenType.PASSWORD_RESET,
      );
      out(`Send this link to ${user.email}, it is valid 15 minutes:`);
      out(passwordResetUrl(deps.appUrl, token.token));
      return 0;
    }

    case 'sync-resend-contacts': {
      if (!deps.resendContacts.isEnabled()) {
        out('Set RESEND_API_KEY and RESEND_NEWS_SEGMENT_ID first');
        return 1;
      }
      const summary = await deps.resendContacts.syncAll();
      out(
        `${summary.synced} of ${summary.total} contacts synced${summary.failed ? `, ${summary.failed} failed (see the logs)` : ''}`,
      );
      return summary.failed > 0 ? 1 : 0;
    }

    case 'change-email': {
      const user = await findUser();
      if (!user) return 1;
      const to = positional[1]?.trim().toLowerCase();
      if (!z.string().email().safeParse(to).success) {
        out(to ? `${to} is not an email address` : USAGE);
        return 1;
      }
      if (to === user.email) {
        out(`${user.email} already is the address of this account`);
        return 1;
      }
      const taken = await deps.prisma.user.findFirst({
        where: {
          email: { equals: to, mode: 'insensitive' },
          userId: { not: user.userId },
        },
        select: { userId: true },
      });
      if (taken) {
        out(`${to} is the address of another account (user ${taken.userId})`);
        return 1;
      }
      const account = await deps.prisma.user.findUniqueOrThrow({
        where: { userId: user.userId },
        select: {
          emailNewsConsentAt: true,
          subscription: { select: { stripeCustomerId: true } },
          clubMemberships: {
            where: { role: ClubRole.OWNER },
            select: {
              club: {
                select: {
                  subscription: { select: { stripeCustomerId: true } },
                },
              },
            },
          },
        },
      });
      // Their own customer, and the one of each club they own
      const customers = [
        account.subscription,
        ...account.clubMemberships.map(({ club }) => club.subscription),
      ].flatMap((row) => row?.stripeCustomerId ?? []);
      const news =
        account.emailNewsConsentAt !== null && deps.resendContacts.isEnabled();
      if (!rest.includes('--yes')) {
        out(
          `This moves user ${user.userId} from ${user.email} to ${to}, with their open invitations${customers.length ? `, ${customers.length} Stripe customer${customers.length === 1 ? '' : 's'}` : ''}${news ? ', their Resend contact' : ''}. Add --yes to confirm.`,
        );
        return 1;
      }

      const old = { equals: user.email, mode: 'insensitive' as const };
      await deps.prisma.$transaction([
        deps.prisma.user.update({
          where: { userId: user.userId },
          // The new address is proven by its next password reset or sign-in
          data: { email: to, emailVerifiedAt: null },
        }),
        // Open invitations find their person by address; answered ones keep
        // the address they were sent to
        deps.prisma.athleteInvitation.updateMany({
          where: {
            email: old,
            OR: [{ status: null }, { status: InvitationStatus.PENDING }],
          },
          data: { email: to },
        }),
        deps.prisma.coachInvitation.updateMany({
          where: { email: old, status: InvitationStatus.PENDING },
          data: { email: to },
        }),
        deps.prisma.clubInvitation.updateMany({
          where: { email: old, acceptedAt: null },
          data: { email: to },
        }),
        // A reset link already sent to the old mailbox must not open the account
        deps.prisma.token.deleteMany({
          where: { userId: user.userId, type: TokenType.PASSWORD_RESET },
        }),
      ]);
      out(`User ${user.userId} moved from ${user.email} to ${to}`);

      let failed = false;
      for (const customerId of customers) {
        try {
          await deps.setStripeCustomerEmail(customerId, to);
          out(`Stripe customer ${customerId} updated`);
        } catch (error) {
          failed = true;
          out(
            `Stripe customer ${customerId} NOT updated, change its email in the Dashboard: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      if (news) {
        const removed = await deps.resendContacts.remove(user.email);
        const synced = await deps.resendContacts.sync(user.userId);
        if (removed && synced) {
          out('Resend contact updated');
        } else {
          failed = true;
          out(
            `Resend contact NOT fully updated (see the logs):${removed ? '' : ` delete ${user.email} there;`}${synced ? '' : ` add ${to} with sync-resend-contacts`}`,
          );
        }
      }
      out(
        `Tell them to sign in again with ${to}, with the same password. With Google or Apple, the account must be the one of ${to}: signing in with ${user.email} would make a second, empty account.`,
      );
      return failed ? 1 : 0;
    }

    case 'delete-user': {
      const user = await findUser();
      if (!user) return 1;
      if (!rest.includes('--yes')) {
        out(
          `This deletes ${user.email} and all their data for good. Add --yes to confirm.`,
        );
        return 1;
      }
      await deps.accountDeletion.deleteAccount(user.userId);
      out(`Deleted ${user.email}`);
      return 0;
    }

    case 'delete-users': {
      const emails = [
        ...new Set(
          (await deps.readInput())
            .split(/\s+/)
            .map((line) => line.trim().toLowerCase())
            .filter(Boolean),
        ),
      ];
      if (emails.length === 0) {
        out('No email on the standard input');
        return 1;
      }
      // Sign-up stores emails in lower case
      const users = await deps.prisma.user.findMany({
        where: { email: { in: emails } },
        select: { userId: true, email: true },
        orderBy: { userId: 'asc' },
      });
      const missing = emails.length - users.length;
      if (!rest.includes('--yes')) {
        out(
          `This deletes ${users.length} account${users.length === 1 ? '' : 's'} and all their data for good${missing ? ` (${missing} email${missing === 1 ? ' matches' : 's match'} no account)` : ''}. Add --yes to confirm.`,
        );
        return 1;
      }

      let failed = 0;
      for (const [index, user] of users.entries()) {
        try {
          await deps.accountDeletion.deleteAccount(user.userId);
        } catch (error) {
          failed++;
          out(
            `Could not delete user ${user.userId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        if ((index + 1) % PROGRESS_EVERY === 0) {
          out(`${index + 1}/${users.length}`);
        }
      }
      out(
        `Deleted ${users.length - failed} account${users.length - failed === 1 ? '' : 's'}${failed ? `, ${failed} failed` : ''}${missing ? `, ${missing} email${missing === 1 ? '' : 's'} matched no account` : ''}`,
      );
      return failed ? 1 : 0;
    }

    case 'garmin-backfill': {
      // Recovers notifications lost on our side: a Garmin backfill sends the
      // activities again, and those already imported are skipped
      const accounts = await deps.prisma.providerAccount.findMany({
        where: {
          provider: ConnectorProvider.GARMIN,
          status: 'active',
          importActivitiesEnabled: true,
        },
        select: { providerAccountId: true },
      });
      await deps.queueFullImports(
        accounts.map((account) => account.providerAccountId),
      );
      out(
        `Backfill queued for ${accounts.length} Garmin account${accounts.length === 1 ? '' : 's'}`,
      );
      return 0;
    }

    case 'streams': {
      const { streams } = deps;
      const [action] = positional;
      if (action === 'status') {
        const { column, table, bucket } = await streams.count();
        out(
          `${column} in the old column, ${table} packed, ${bucket} in the bucket`,
        );
        return 0;
      }
      const limit = Number(option('--limit'));
      if (!Number.isInteger(limit) || limit <= 0) {
        out(USAGE);
        return 1;
      }
      if (action === 'check') {
        const { read, faults } = await streams.check(limit);
        faults.slice(0, 20).forEach((fault) => out(fault));
        out(`${read} recordings read, ${faults.length} faults`);
        return faults.length ? 1 : 0;
      }
      const move = {
        pack: () => streams.emptyColumn({ limit }),
        offload: () => streams.offload({ limit }),
        'bring-back': () => streams.bringBack({ limit }),
      }[action];
      if (!move) {
        out(USAGE);
        return 1;
      }
      if (!rest.includes('--yes')) {
        out(`This moves up to ${limit} recordings. Add --yes to confirm.`);
        return 1;
      }
      const result = await move();
      out(summary(result));
      return result.failed ? 1 : 0;
    }

    case 'campaign-preview': {
      const user = await findUser();
      if (!user) return 1;
      out(user.email);
      for (const line of await deps.campaignPreview(user.userId)) out(line);
      return 0;
    }

    case 'migration-code': {
      const user = await findUser();
      if (!user) return 1;
      if (!rest.includes('--yes')) {
        out(
          `This makes a code for ${user.email}: half price for the first year of Coach or Coach Pro, usable once, by this account only. Add --yes to confirm.`,
        );
        return 1;
      }
      const code = await deps.migrationCode(user);
      if (!code) {
        out(
          'Billing is not configured on this instance: there is nothing to discount',
        );
        return 1;
      }
      out(`Code for ${user.email}: ${code}`);
      out(
        'To type on the Stripe payment page of Coach or Coach Pro (yearly or monthly), from this account.',
      );
      return 0;
    }

    case 'migration-analyze': {
      const ids = positional.map(Number);
      if (
        ids.length === 0 ||
        ids.some((id) => !Number.isInteger(id) || id <= 0)
      ) {
        out(USAGE);
        return 1;
      }
      const rows = await deps.prisma.migrationImport.findMany({
        where: { migrationImportId: { in: ids } },
        select: {
          migrationImportId: true,
          source: true,
          status: true,
          files: true,
          credentials: true,
          athleteId: true,
          user: { select: { athlete: { select: { athleteId: true } } } },
        },
      });
      const toOwner = rest.includes('--to-owner');
      const thenImport = rest.includes('--import');
      const source = option('--source');
      if (
        source !== undefined &&
        !(Object.values(MigrationSource) as string[]).includes(source)
      ) {
        out(
          `Unknown source ${source}: ${Object.values(MigrationSource).join(', ')}`,
        );
        return 1;
      }
      const ready: number[] = [];
      for (const id of ids) {
        const row = rows.find((r) => r.migrationImportId === id);
        const kept =
          (Array.isArray(row?.files) && row.files.length > 0) ||
          Boolean(row?.credentials);
        const why = !row
          ? 'no such import'
          : BUSY.includes(row.status)
            ? `${row.status.toLowerCase()} now`
            : row.status === MigrationStatus.UNDONE
              ? 'undone by its owner'
              : !kept
                ? 'its files are deleted'
                : toOwner && !row.athleteId && !row.user?.athlete
                  ? 'its uploader has no calendar'
                  : null;
        out(
          `${id}\t${row?.source ?? '-'}\t${row?.status ?? '-'}\t${why ? `skipped: ${why}` : 'ok'}`,
        );
        if (!why) ready.push(id);
      }
      if (ready.length === 0) return 1;
      if (!rest.includes('--yes')) {
        out(
          `This analyses ${ready.length} import${ready.length === 1 ? '' : 's'} again${thenImport ? ' and imports what they read, without asking their owners' : ': their owners confirm them in the app'}. Add --yes to confirm.`,
        );
        return 1;
      }
      if (source) {
        await deps.prisma.migrationImport.updateMany({
          where: { migrationImportId: { in: ready } },
          data: { source: source as MigrationSource },
        });
      }
      if (toOwner) {
        for (const row of rows) {
          if (!ready.includes(row.migrationImportId) || row.athleteId) continue;
          await deps.prisma.migrationImport.update({
            where: { migrationImportId: row.migrationImportId },
            data: { athleteId: row.user?.athlete?.athleteId },
          });
        }
      }
      await deps.queueMigrationAnalyses(ready, thenImport);
      out(
        `Queued ${ready.length} analys${ready.length === 1 ? 'is' : 'es'}${thenImport ? ', then the import' : ''}: follow them with migration_import.status`,
      );
      return 0;
    }

    case 'grant-offer': {
      const user = await findUser();
      if (!user) return 1;
      const offer = positional[1]?.toUpperCase();
      const until = endOfDay(option('--until'));
      if ((offer !== 'COACH_PRO' && offer !== 'CLUB') || !until) {
        out(USAGE);
        return 1;
      }
      const day = until.toISOString().slice(0, 10);

      if (offer === 'CLUB') {
        const club = await ownedClub(user);
        if (!club) return 1;
        if (club.subscription?.stripeSubscriptionId) {
          out(
            `${club.name} pays for the Club plan through Stripe: nothing to grant`,
          );
          return 1;
        }
        if (!rest.includes('--yes')) {
          out(
            `This gives ${club.name} (club ${club.clubId}) the Club plan until ${day}. Add --yes to confirm.`,
          );
          return 1;
        }
        // Run again with another day, it moves the end
        await deps.prisma.clubSubscription.upsert({
          where: { clubId: club.clubId },
          create: {
            clubId: club.clubId,
            status: 'active',
            currentPeriodEnd: until,
          },
          update: { status: 'active', currentPeriodEnd: until },
        });
        out(
          `${club.name} (club ${club.clubId}) has the Club plan until ${day}`,
        );
        return 0;
      }

      const subscription = await deps.prisma.subscription.findUnique({
        where: { userId: user.userId },
        select: { plan: true, provider: true, status: true },
      });
      // A store renews and ends its own subscriptions: granting over one
      // would be undone by its next notification
      if (subscription?.provider && subscription.status !== 'canceled') {
        out(
          `${user.email} has a ${subscription.plan} subscription billed by ${subscription.provider}: nothing granted`,
        );
        return 1;
      }
      if (!rest.includes('--yes')) {
        out(
          `This gives ${user.email} Coach Pro until ${day}, without payment. Add --yes to confirm.`,
        );
        return 1;
      }
      const granted = {
        plan: 'COACH_PRO' as const,
        status: 'active' as const,
        provider: null,
        billingInterval: null,
        amountCents: null,
        currency: null,
        stripeSubscriptionId: null,
        cancelAtPeriodEnd: false,
        currentPeriodEnd: until,
      };
      await deps.prisma.subscription.upsert({
        where: { userId: user.userId },
        create: { userId: user.userId, ...granted },
        update: granted,
      });
      out(`${user.email} has Coach Pro until ${day}`);
      return 0;
    }

    case 'revoke-offer': {
      const user = await findUser();
      if (!user) return 1;

      if (option('--club')) {
        const club = await ownedClub(user);
        if (!club) return 1;
        if (!club.subscription) {
          out(`${club.name} has no Club plan: nothing to revoke`);
          return 0;
        }
        if (club.subscription.stripeSubscriptionId) {
          out(
            `${club.name} pays for the Club plan through Stripe: cancel it there`,
          );
          return 1;
        }
        if (!rest.includes('--yes')) {
          out(
            `This takes the Club plan back from ${club.name} (club ${club.clubId}): its members stay, new ones are limited. Add --yes to confirm.`,
          );
          return 1;
        }
        await deps.prisma.clubSubscription.delete({
          where: { clubId: club.clubId },
        });
        out(`${club.name} (club ${club.clubId}) is back on the free plan`);
        return 0;
      }

      const subscription = await deps.prisma.subscription.findUnique({
        where: { userId: user.userId },
        select: { plan: true, provider: true },
      });
      if (!subscription || subscription.plan === 'FREE') {
        out(`${user.email} is on the free plan: nothing to revoke`);
        return 0;
      }
      if (subscription.provider) {
        out(
          `${user.email} has a ${subscription.plan} subscription billed by ${subscription.provider}: cancel it there`,
        );
        return 1;
      }
      if (!rest.includes('--yes')) {
        out(
          `This puts ${user.email} back on the free plan: their athletes stay, new ones are limited. Add --yes to confirm.`,
        );
        return 1;
      }
      await deps.prisma.subscription.update({
        where: { userId: user.userId },
        data: { plan: 'FREE', status: 'active', currentPeriodEnd: null },
      });
      out(`${user.email} is back on the free plan`);
      return 0;
    }

    default:
      out(USAGE);
      return command && command !== 'help' && command !== '--help' ? 1 : 0;
  }
}
