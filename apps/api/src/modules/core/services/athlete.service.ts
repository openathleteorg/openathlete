import { subject } from '@casl/ability';

import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { Athlete, SportType } from '@openathlete/database';
import { GarminDataAthletes } from '@openathlete/shared';

import { withoutDemoEmail } from 'src/common/utils/demo-athlete';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { AthleteInvitationService } from 'src/modules/auth/services/athlete-invitation.service';
import { CoachInvitationService } from 'src/modules/auth/services/coach-invitation.service';
import {
  cleanUpEndedCoaching,
  endingCoaching,
} from 'src/modules/club/club-access';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { DemoAthleteService } from './demo-athlete.service';

const ATHLETE_INCLUDES = {
  trainingZones: {
    include: {
      values: true,
    },
    orderBy: { index: 'asc' as const },
  },
  user: {
    select: {
      userId: true,
      firstName: true,
      lastName: true,
      email: true,
      demoOwnerId: true,
      timeZone: true,
    },
  },
};

@Injectable()
export class AthleteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private athleteInvitationService: AthleteInvitationService,
    private coachInvitationService: CoachInvitationService,
    private readonly demoAthletes: DemoAthleteService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  private async seedDefaultHeartrateZonesIfEmpty(athleteId: number) {
    const count = await this.prisma.trainingZone.count({
      where: { athleteId: athleteId },
    });
    if (count > 0) return;

    const DEFAULT_HR_ZONES = [
      {
        name: 'Zone 1',
        description: 'Recovery',
        min: 0,
        max: 131,
        color: '#9CA3AF', // gray-400
      },
      {
        name: 'Zone 2',
        description: 'Endurance',
        min: 132,
        max: 142,
        color: '#22C55E', // green-500
      },
      {
        name: 'Zone 3',
        description: 'Tempo',
        min: 143,
        max: 152,
        color: '#EAB308', // yellow-500
      },
      {
        name: 'Zone 4',
        description: 'Threshold',
        min: 153,
        max: 163,
        color: '#F97316', // orange-500
      },
      {
        name: 'Zone 5',
        description: 'VO2 Max',
        min: 164,
        max: 220,
        color: '#EF4444', // red-500
      },
    ];

    const allSports = Object.values(SportType) as SportType[];
    for (let i = 0; i < DEFAULT_HR_ZONES.length; i++) {
      const z = DEFAULT_HR_ZONES[i];
      await this.prisma.trainingZone.create({
        data: {
          name: z.name,
          description: z.description,
          index: i,
          type: 'HEARTRATE',
          color: z.color,
          athleteId: athleteId,
          values: {
            create: [
              {
                min: z.min,
                max: z.max,
                sports: allSports,
              },
            ],
          },
        },
      });
    }
  }

  async getAthleteById(id: Athlete['athleteId'], user: AuthUser) {
    let athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: id },
      include: ATHLETE_INCLUDES,
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    const ability = await this.abilities.getFor({ user });
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }

    if (athlete.trainingZones.length === 0) {
      await this.seedDefaultHeartrateZonesIfEmpty(athlete.athleteId);
      athlete = await this.prisma.athlete.findUnique({
        where: { athleteId: id },
        include: ATHLETE_INCLUDES,
      });
    }

    return athlete && { ...athlete, user: withoutDemoEmail(athlete.user) };
  }

  async getAthleteByUserId(user: AuthUser) {
    let athlete = await this.prisma.athlete.findFirst({
      where: { userId: user.userId },
      include: ATHLETE_INCLUDES,
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    const ability = await this.abilities.getFor({ user });
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }

    if (athlete.trainingZones.length === 0) {
      await this.seedDefaultHeartrateZonesIfEmpty(athlete.athleteId);
      athlete = await this.prisma.athlete.findFirst({
        where: { userId: user.userId },
        include: ATHLETE_INCLUDES,
      });
    }

    return athlete;
  }

  async getMyCoachedAthletes(userId: AuthUser['userId']) {
    const athletes = await this.prisma.athlete.findMany({
      where: { coachAthletes: { some: { userId: userId } } },
      include: {
        ...ATHLETE_INCLUDES,
        coachAthletes: {
          where: { userId },
          select: { club: { select: { clubId: true, name: true } } },
        },
      },
    });

    // The club through which the coach coaches the athlete, if any: the
    // club, not the coach, ends that link
    return athletes.map(({ coachAthletes, ...athlete }) => ({
      ...athlete,
      user: withoutDemoEmail(athlete.user),
      club: coachAthletes[0]?.club ?? null,
    }));
  }

  /**
   * The athletes the user sees (their own profile and the ones they coach)
   * holding data from Garmin: Garmin's brand guidelines require its
   * attribution wherever that data, or anything derived from it, is shown.
   */
  async getGarminDataAthleteIds(
    userId: AuthUser['userId'],
  ): Promise<GarminDataAthletes> {
    // In two steps: with the visible athletes and Garmin data in one OR,
    // PostgreSQL scanned every Garmin activity and metric (0.7 s a call)
    const visible = await this.prisma.athlete.findMany({
      where: { OR: [{ userId }, { coachAthletes: { some: { userId } } }] },
      select: { athleteId: true },
    });
    const athletes = await this.prisma.athlete.findMany({
      where: {
        AND: [
          { athleteId: { in: visible.map(({ athleteId }) => athleteId) } },
          {
            OR: [
              { events: { some: { activity: { provider: 'GARMIN' } } } },
              { metrics: { some: { source: 'GARMIN' } } },
            ],
          },
        ],
      },
      select: { athleteId: true },
    });
    return { athleteIds: athletes.map(({ athleteId }) => athleteId) };
  }

  async getMyCoaches(userId: AuthUser['userId']) {
    // Through the athlete profile the user owns: its id is not the user's
    const coaches = await this.prisma.user.findMany({
      where: { coachAthletes: { some: { athlete: { userId } } } },
      select: {
        userId: true,
        firstName: true,
        lastName: true,
        email: true,
        coachAthletes: {
          where: { athlete: { userId } },
          select: { club: { select: { clubId: true, name: true } } },
        },
      },
    });
    return coaches.map(({ coachAthletes, ...coach }) => ({
      ...coach,
      club: coachAthletes[0]?.club ?? null,
    }));
  }

  async inviteCoach(userId: AuthUser['userId'], email: string) {
    await this.coachInvitationService.createInvitation(userId, email);
  }

  async inviteAthlete(userId: AuthUser['userId'], email: string) {
    await this.athleteInvitationService.createInvitation(userId, email);
  }

  inviteAthletes(userId: AuthUser['userId'], emails: string[]) {
    return this.athleteInvitationService.bulkCreateInvitations(userId, emails);
  }

  async getSentAthleteInvitations(userId: AuthUser['userId']) {
    return this.athleteInvitationService.getSentInvitationsForCoach(userId);
  }

  async cancelAthleteInvitation(
    userId: AuthUser['userId'],
    invitationId: number,
  ) {
    await this.athleteInvitationService.cancelInvitation(userId, invitationId);
  }

  async resendAthleteInvitation(
    userId: AuthUser['userId'],
    invitationId: number,
  ) {
    return this.athleteInvitationService.resendInvitation(userId, invitationId);
  }

  async getSentCoachInvitations(userId: AuthUser['userId']) {
    return this.coachInvitationService.getSentInvitationsForAthlete(userId);
  }

  async cancelCoachInvitation(
    userId: AuthUser['userId'],
    invitationId: number,
  ) {
    await this.coachInvitationService.cancelInvitationByAthlete(
      userId,
      invitationId,
    );
  }

  async removeAthlete(
    userId: AuthUser['userId'],
    athleteId: Athlete['athleteId'],
  ) {
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: athleteId },
      select: { user: { select: { demoOwnerId: true } } },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    // The demo is no one else's athlete: unlinking it deletes it, as its own
    // remove button does
    if (athlete.user.demoOwnerId === userId) {
      return this.demoAthletes.remove(userId);
    }

    await this.unlink({ userId, athleteId });
  }

  /**
   * Ends a link the coach and athlete made themselves. A link a club made
   * goes when they leave the club, not from here.
   */
  private async unlink(pair: { userId: number; athleteId: number }) {
    await endingCoaching(this.prisma, this.events, async (tx, ended) => {
      const { count } = await tx.coachAthlete.deleteMany({
        where: { ...pair, clubId: null },
      });
      const clubLink = await tx.coachAthlete.findFirst({
        where: pair,
        select: { club: { select: { name: true } } },
      });
      if (clubLink && count === 0) {
        throw new ConflictException(
          `The club ${clubLink.club?.name} manages this link: leave the club, or ask its admins`,
        );
      }
      ended.push(...(await cleanUpEndedCoaching(tx, [pair])));
    });
  }

  async removeCoach(userId: AuthUser['userId'], coachId: Athlete['userId']) {
    const user = await this.prisma.user.findUnique({
      where: { userId: coachId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: userId },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    await this.unlink({ userId: user.userId, athleteId: athlete.athleteId });
  }
}
