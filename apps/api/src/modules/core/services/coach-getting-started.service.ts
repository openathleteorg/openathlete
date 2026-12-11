import { Injectable } from '@nestjs/common';

import {
  CoachGettingStartedDto,
  GettingStartedStep,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** Where a new coach stands on their first steps */
@Injectable()
export class CoachGettingStartedService {
  constructor(private readonly prisma: PrismaService) {}

  async get(coachUserId: number): Promise<CoachGettingStartedDto> {
    // Athletes the coach still follows, the demo one aside
    const coached = {
      coachAthletes: { some: { userId: coachUserId } },
      user: { demoOwnerId: null },
    };
    const [coach, linked, invitations, sent, weeks, imported] =
      await Promise.all([
        this.prisma.user.findUniqueOrThrow({
          where: { userId: coachUserId },
          select: { coachSkippedSteps: true },
        }),
        this.prisma.athlete.findMany({
          where: coached,
          select: { user: { select: { email: true } } },
        }),
        this.prisma.athleteInvitation.findMany({
          // A null status is an invitation waiting for its sign-up
          where: {
            userId: coachUserId,
            OR: [{ status: null }, { status: { not: 'REJECTED' } }],
          },
          select: { email: true },
        }),
        this.prisma.providerWorkoutExport.findFirst({
          where: {
            status: 'success',
            athlete: coached,
            workout: { eventTraining: { event: { createdById: coachUserId } } },
          },
          select: { providerWorkoutExportId: true },
        }),
        // Weeks start on Monday in PostgreSQL, as in the calendar
        this.prisma.$queryRaw<{ found: number }[]>`
        SELECT 1 AS found
        FROM event e
        JOIN coach_athlete ca ON ca.athlete_id = e.athlete_id AND ca.user_id = ${coachUserId}
        JOIN athlete a ON a.athlete_id = e.athlete_id
        JOIN "user" u ON u.user_id = a.user_id AND u.demo_owner_id IS NULL
        WHERE e.type = 'TRAINING' AND e.created_by_id = ${coachUserId}
        GROUP BY e.athlete_id, date_trunc('week', e.start_date)
        HAVING count(*) >= 3
        LIMIT 1`,
        this.prisma.migrationImport.findFirst({
          where: { userId: coachUserId, status: 'DONE' },
          select: { migrationImportId: true },
        }),
      ]);
    // An accepted invitation and its athlete are one person
    const emails = new Set(
      [
        ...linked.map((a) => a.user.email),
        ...invitations.map((i) => i.email),
      ].map((email) => email.toLowerCase()),
    );
    return {
      invited: emails.size,
      workoutSent: !!sent,
      weekPlanned: weeks.length > 0,
      libraryImported: !!imported,
      skipped: coach.coachSkippedSteps as GettingStartedStep[],
    };
  }

  /** The coach marks a step as done without doing it */
  async skip(
    coachUserId: number,
    step: GettingStartedStep,
  ): Promise<CoachGettingStartedDto> {
    const { coachSkippedSteps } = await this.prisma.user.findUniqueOrThrow({
      where: { userId: coachUserId },
      select: { coachSkippedSteps: true },
    });
    if (!coachSkippedSteps.includes(step))
      await this.prisma.user.update({
        where: { userId: coachUserId },
        data: { coachSkippedSteps: { push: step } },
      });
    return this.get(coachUserId);
  }
}
