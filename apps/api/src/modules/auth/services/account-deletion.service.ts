import { Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { ClubRole, Prisma } from '@openathlete/database';

import { AccountDeletingEvent, CoachingEndedEvent } from 'src/events';
import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import {
  handOverClubLibrary,
  releaseOwnedClubs,
} from 'src/modules/club/club-ownership';
import {
  keptFilesOf,
  removeKeptFiles,
} from 'src/modules/migration/migration-files.service';
import { ResendContactsService } from 'src/modules/notification/services/resend-contacts.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { StorageService } from 'src/modules/stored-files/storage.service';
import { StripeService } from 'src/modules/subscription/services/stripe.service';

type Tx = Prisma.TransactionClient;

const ENDED_SUBSCRIPTION_STATUSES = new Set(['canceled', 'incomplete_expired']);

/**
 * Permanently deletes a user and everything they own (GDPR erasure).
 *
 * Most foreign keys restrict deletion, so rows are removed children first,
 * in one transaction: either the whole account goes or nothing does. The
 * account deletion integration test fails when the schema gains a foreign
 * key that this service does not handle.
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripeService: StripeService,
    // Absent from the CLI, which loads no listeners
    @Optional() private readonly eventEmitter?: EventEmitter2,
    @Optional() private readonly analytics?: AnalyticsService,
    // Absent from the CLI too: the daily cleanup then deletes the objects
    // left without a row
    @Optional() private readonly storage?: StorageService,
    @Optional() private readonly resendContacts?: ResendContactsService,
  ) {}

  async deleteAccount(userId: number): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { userId },
      select: {
        email: true,
        analyticsConsentAt: true,
        athlete: { select: { athleteId: true } },
        subscription: {
          select: { stripeSubscriptionId: true, status: true },
        },
      },
    });

    // Stop billing first: if Stripe fails, the account is kept so the
    // deletion can be retried instead of leaving a paying ghost customer
    const subscription = user.subscription;
    if (
      subscription?.stripeSubscriptionId &&
      !ENDED_SUBSCRIPTION_STATUSES.has(subscription.status)
    ) {
      await this.stripeService.cancelSubscriptionNow(
        subscription.stripeSubscriptionId,
      );
    }

    // The same for the Club plan of each club that goes with its owner. A
    // club that passes to an admin keeps its plan: its invoices then go to
    // the new owner, once the account is gone
    const clubHandovers: { customerId: string; email: string }[] = [];
    const ownedClubs = await this.prisma.clubMember.findMany({
      where: { userId, role: ClubRole.OWNER },
      select: {
        club: {
          select: {
            subscription: {
              select: {
                stripeSubscriptionId: true,
                stripeCustomerId: true,
                status: true,
              },
            },
            // The successor releaseOwnedClubs picks
            members: {
              where: { role: ClubRole.ADMIN },
              orderBy: [{ createdAt: 'asc' }, { clubMemberId: 'asc' }],
              take: 1,
              select: { user: { select: { email: true } } },
            },
          },
        },
      },
    });
    for (const { club } of ownedClubs) {
      const plan = club.subscription;
      if (
        !plan?.stripeSubscriptionId ||
        ENDED_SUBSCRIPTION_STATUSES.has(plan.status)
      ) {
        continue;
      }
      const successor = club.members[0]?.user;
      if (!successor) {
        await this.stripeService.cancelSubscriptionNow(
          plan.stripeSubscriptionId,
        );
      } else if (plan.stripeCustomerId) {
        clubHandovers.push({
          customerId: plan.stripeCustomerId,
          email: successor.email,
        });
      }
    }

    const athleteId = user.athlete?.athleteId;

    // Images and activity files before the rows that reference them: if the
    // bucket fails, the account is kept and the deletion can be retried
    if (this.storage?.isEnabled()) {
      const images = await this.prisma.storedFile.findMany({
        where: { ownerUserId: userId },
        select: { key: true },
      });
      const activityFiles = athleteId
        ? await this.prisma.activityFile.findMany({
            where: { activity: { event: { athleteId } } },
            select: { key: true },
          })
        : [];
      const files = [...images, ...activityFiles];
      if (files.length > 0) {
        await this.storage.delete(files.map((file) => file.key));
      }
    }
    // Uploaded exports of other platforms, in the bucket or the local folder:
    // the user's own, and those a coach uploaded for them (their rows go
    // with the athlete)
    const imports = await this.prisma.migrationImport.findMany({
      where: {
        OR: [{ userId }, ...(athleteId ? [{ athleteId }] : [])],
      },
      select: { files: true },
    });
    await removeKeptFiles(
      this.storage,
      imports.flatMap((row) => keptFilesOf(row.files)),
    );

    // A demo athlete the user added goes with them, as an account of its own, once
    // the files are gone so a failing bucket keeps both accounts
    const demos = await this.prisma.user.findMany({
      where: { demoOwnerId: userId },
      select: { userId: true },
    });
    for (const demo of demos) await this.deleteAccount(demo.userId);

    // Providers are told while the tokens still exist (Garmin requires it)
    await this.eventEmitter?.emitAsync(
      AccountDeletingEvent.SLUG,
      new AccountDeletingEvent({ userId, athleteId }),
    );

    const endedCoaching = await this.prisma.$transaction(
      async (tx) => {
        // Its recordings leave the bucket now, not after the backups
        await tx.$executeRaw`SELECT set_config('openathlete.erase_streams', 'on', true)`;
        // First, as it changes what the user owns: clubs pass to an admin
        // or go (their library back to its authors), and what the user put
        // in other clubs' libraries stays there. Memberships, group seats
        // and their own groups cascade with the user.
        const ended = await releaseOwnedClubs(tx, userId);
        ended.push(
          ...(await tx.coachAthlete.findMany({
            where: { userId },
            select: { userId: true, athleteId: true },
          })),
        );
        await handOverClubLibrary(tx, userId);

        // Before the activities: each one would otherwise clear its records
        // one by one
        if (athleteId) {
          await tx.record.deleteMany({ where: { athleteId } });
        }

        const templateEvents = await tx.eventTemplate.findMany({
          where: { userId },
          select: { eventId: true },
        });
        const athleteEvents = athleteId
          ? await tx.event.findMany({
              where: { athleteId },
              select: { eventId: true },
            })
          : [];

        // Templates are standalone copies of events, owned through the
        // template rather than an athlete
        await this.deleteEvents(tx, [
          ...athleteEvents.map((event) => event.eventId),
          ...templateEvents.map((template) => template.eventId),
        ]);

        if (athleteId) {
          await this.deleteAthleteData(tx, athleteId);
        }
        await this.deleteQuestionnaires(tx, userId);
        await this.deleteUserData(tx, userId);

        if (athleteId) {
          await tx.athlete.delete({ where: { athleteId } });
        }
        // Messages, read receipts and thread memberships cascade, and so do
        // the accesses given to AI agents (MCP) with their tokens and codes
        await tx.user.delete({ where: { userId } });

        await tx.messageThread.deleteMany({
          where: { participants: { none: {} } },
        });
        return ended;
      },
      { timeout: 60_000 },
    );
    this.eventEmitter?.emit(
      CoachingEndedEvent.SLUG,
      new CoachingEndedEvent({ pairs: endedCoaching }),
    );

    // Not worth undoing a deletion for: the plan still runs, and the new
    // owner can change the address from the club page
    for (const { customerId, email } of clubHandovers) {
      try {
        await this.stripeService.updateClubCustomer(customerId, { email });
      } catch (error) {
        this.logger.error(
          `Could not hand a club's Stripe customer over: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // After the rows are gone, and not awaited: a failed or slow removal
    // never keeps the account (remove never throws)
    void this.resendContacts?.remove(user.email);

    this.logger.log(`Account deleted for user ${userId}`);
    // After the fact, and read before: the consent went with the row
    if (user.analyticsConsentAt)
      this.analytics?.send(userId, 'account_deleted');
  }

  private async deleteEvents(tx: Tx, eventIds: number[]) {
    if (eventIds.length === 0) return;
    const inEvents = { eventId: { in: eventIds } };

    const activities = await tx.eventActivity.findMany({
      where: inEvents,
      select: { eventActivityId: true },
    });
    const inActivities = {
      eventActivityId: {
        in: activities.map((activity) => activity.eventActivityId),
      },
    };

    await tx.eventTemplate.deleteMany({ where: inEvents });
    // Coaches' notices copy the activity name and RPE: the foreign key only
    // clears event_id, which would leave those copies behind
    await tx.activityChatNotice.deleteMany({ where: inEvents });

    await tx.activityFeedbackQuestion.deleteMany({ where: inActivities });
    await tx.activityFeedbackEmbedding.deleteMany({ where: inActivities });
    await tx.eventActivityWeather.deleteMany({ where: inActivities });
    await tx.eventActivityNormalizationFactor.deleteMany({
      where: { normalization: inActivities },
    });
    await tx.eventActivityNormalization.deleteMany({ where: inActivities });
    // Segments, training load entries, activity threads and files cascade
    await tx.eventActivity.deleteMany({ where: inEvents });

    // Workouts (steps, repeats, targets) cascade from their training
    await tx.providerWorkoutExport.deleteMany({
      where: { workout: { eventTraining: inEvents } },
    });
    await tx.eventTraining.deleteMany({ where: inEvents });
    await tx.eventCompetition.deleteMany({ where: inEvents });
    await tx.eventNote.deleteMany({ where: inEvents });
    // Answers cascade
    await tx.eventQuestionnaire.deleteMany({ where: inEvents });

    await tx.event.deleteMany({ where: { eventId: { in: eventIds } } });
  }

  /**
   * A coach's questionnaires. What their athletes answered stays theirs:
   * those questionnaires survive without a coach (the foreign key clears).
   * Occurrences still unanswered go, as no one would read them.
   */
  private async deleteQuestionnaires(tx: Tx, userId: number) {
    const ofCoach = { questionnaire: { coachUserId: userId } };
    const unanswered = await tx.event.findMany({
      where: { questionnaire: { ...ofCoach, answeredAt: null } },
      select: { eventId: true },
    });
    await this.deleteEvents(
      tx,
      unanswered.map((event) => event.eventId),
    );
    // Questions cascade
    await tx.questionnaire.deleteMany({
      where: { coachUserId: userId, events: { none: {} } },
    });
  }

  private async deleteAthleteData(tx: Tx, athleteId: number) {
    const ofAthlete = { athleteId };

    await tx.trainingZoneValue.deleteMany({
      where: { trainingZone: ofAthlete },
    });
    await tx.trainingZone.deleteMany({ where: ofAthlete });
    await tx.equipment.deleteMany({ where: ofAthlete });
    await tx.providerWorkoutExport.deleteMany({ where: ofAthlete });
    await tx.providerAccount.deleteMany({ where: ofAthlete });
    await tx.athleteSettings.deleteMany({ where: ofAthlete });
    await tx.athleteInjury.deleteMany({ where: ofAthlete });
    await tx.coachAthlete.deleteMany({ where: ofAthlete });
    // Training weeks cascade from cycles; cycles only lose the athlete
    await tx.cycle.deleteMany({ where: ofAthlete });
    // Cascades too; the coach was told this athlete lacked a target
    await tx.clubSessionTargetNotice.deleteMany({ where: ofAthlete });
    // Cascade too; health data, so what goes is said here
    await tx.menstrualShare.deleteMany({ where: ofAthlete });
    // The symptoms go with their day
    await tx.menstrualDayLog.deleteMany({ where: ofAthlete });
    await tx.menstrualPeriod.deleteMany({ where: ofAthlete });
    await tx.menstrualSettings.deleteMany({ where: ofAthlete });
    await tx.mcpCoachAccess.deleteMany({ where: ofAthlete });
    // Metrics, sleep nights, availability, training plans and load
    // calculations cascade
  }

  private async deleteUserData(tx: Tx, userId: number) {
    // Cascades with the user; before the folders it may sit in. Plans
    // applied from them stay with their athletes
    await tx.trainingPlanTemplate.deleteMany({ where: { userId } });
    await tx.eventTemplateFolder.deleteMany({ where: { userId } });
    await tx.token.deleteMany({ where: { userId } });
    await tx.subscription.deleteMany({ where: { userId } });
    // One-time payments: Stripe keeps the invoices the accounts need
    await tx.supporterPayment.deleteMany({ where: { userId } });
    // Agent messages and their blocks cascade
    await tx.agentThread.deleteMany({ where: { userId } });
    await tx.athleteInvitation.deleteMany({ where: { userId } });
    await tx.coachInvitation.deleteMany({
      where: { OR: [{ athleteUserId: userId }, { coachUserId: userId }] },
    });
    await tx.coachAthlete.deleteMany({ where: { userId } });
    // Cascades too; what athletes shared with the user as their coach
    await tx.menstrualShare.deleteMany({ where: { coachUserId: userId } });
    await tx.mcpCoachAccess.deleteMany({ where: { coachUserId: userId } });
    // Cascades too; said here so the list of what goes stays complete
    await tx.lifecycleEmail.deleteMany({ where: { userId } });
    // Cascades too; the request sent to the hosted instance's team
    await tx.coachSearchRequest.deleteMany({ where: { userId } });
    // Cascades too; the exercises a coach created go with their account
    await tx.customExercise.deleteMany({ where: { userId } });
    // Cascades too; the blocks kept for the session editor
    await tx.workoutBlock.deleteMany({ where: { userId } });
    // Cascades too; the routes a coach kept, not their copies in sessions
    await tx.coachRoute.deleteMany({ where: { userId } });
  }
}
