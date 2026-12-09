import { ForbiddenException, Injectable } from '@nestjs/common';

import { ClubRole } from '@openathlete/database';

import {
  AccountExportService,
  ExportSink,
} from 'src/modules/auth/services/account-export.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { requireClubRole } from './club.service';

export const CLUB_EXPORT_FORMAT = 'openathlete-club-export-v1';

/**
 * The whole of a club in one file, for its owner: its groups and staff,
 * its athlete members, and for each athlete the club follows individually
 * their sessions, activities and questionnaire answers, in the format of
 * the account export. Athletes the club does not follow are listed without
 * their training: the club has no access to it.
 *
 * Streamed in the response as it is read, like the account export: nothing
 * is stored, so it works wherever the API runs, alone or beside a worker.
 */
@Injectable()
export class ClubExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly account: AccountExportService,
    private readonly features: FeatureAccessService,
  ) {}

  /**
   * The owner of a club on Organisation; any owner where nothing is sold,
   * since there everything is available.
   */
  async assertOwner(userId: number, clubId: number): Promise<void> {
    const role = await requireClubRole(this.prisma, clubId, userId);
    if (role !== ClubRole.OWNER) {
      throw new ForbiddenException('Only the owner exports the club');
    }
    if (
      this.features.billingEnabled &&
      (await this.features.clubPlan(clubId)) !== 'organisation'
    ) {
      throw new ForbiddenException('ORGANISATION_REQUIRED');
    }
  }

  /** Writes the club's export, after `assertOwner` */
  async export(clubId: number, sink: ExportSink): Promise<void> {
    const club = await this.prisma.club.findUniqueOrThrow({
      where: { clubId },
      select: {
        name: true,
        description: true,
        createdAt: true,
        groups: {
          select: {
            athleteGroupId: true,
            name: true,
            parentId: true,
            members: { select: { athleteId: true } },
          },
          orderBy: { athleteGroupId: 'asc' },
        },
        members: {
          select: {
            role: true,
            createdAt: true,
            user: {
              select: {
                firstName: true,
                lastName: true,
                email: true,
                athlete: { select: { athleteId: true } },
              },
            },
          },
          orderBy: { clubMemberId: 'asc' },
        },
      },
    });
    // Athletes the club's staff follow individually: the club reaches
    // their training, and only theirs
    const followed = new Set(
      (
        await this.prisma.coachAthlete.findMany({
          where: { clubId },
          select: { athleteId: true },
        })
      ).map((link) => link.athleteId),
    );
    const person = ({
      firstName,
      lastName,
      email,
    }: (typeof club.members)[number]['user']) => ({
      firstName,
      lastName,
      email,
    });

    sink.write('{');
    sink.write(`"format":${JSON.stringify(CLUB_EXPORT_FORMAT)},`);
    sink.write(`"exportedAt":${JSON.stringify(new Date().toISOString())},`);
    sink.write(
      `"club":${JSON.stringify({
        name: club.name,
        description: club.description,
        createdAt: club.createdAt,
        groups: club.groups,
      })},`,
    );
    sink.write(
      `"staff":${JSON.stringify(
        club.members
          .filter((member) => member.role !== ClubRole.ATHLETE)
          .map((member) => ({
            ...person(member.user),
            role: member.role,
            since: member.createdAt,
          })),
      )},`,
    );
    sink.write('"athletes":[');
    let first = true;
    for (const member of club.members) {
      if (member.role !== ClubRole.ATHLETE) continue;
      const athleteId = member.user.athlete?.athleteId ?? null;
      const isFollowed = athleteId !== null && followed.has(athleteId);
      const profile = JSON.stringify({
        athleteId,
        ...person(member.user),
        since: member.createdAt,
        followed: isFollowed,
      });
      sink.write(`${first ? '' : ','}${profile.slice(0, -1)},"events":[`);
      if (isFollowed) {
        await this.account.writeEvents(athleteId, sink, false);
      }
      sink.write(']}');
      first = false;
    }
    sink.write(']}');
    sink.end();
  }
}
