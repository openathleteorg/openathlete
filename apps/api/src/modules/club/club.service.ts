import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { ClubRole, Prisma, UserRole } from '@openathlete/database';
import {
  ClubDetailDto,
  ClubMemberDto,
  ClubSummaryDto,
  CreateClubDto,
  UpdateClubDto,
  isClubAdmin,
  isClubStaff,
} from '@openathlete/shared';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { StripeService } from 'src/modules/subscription/services/stripe.service';

import {
  ClubFollow,
  ClubFollowRefused,
  clubFollows,
  dissolveClubAccess,
  endingCoaching,
  followClubAthlete,
  syncClubAccess,
  unfollowClubAthlete,
} from './club-access';

type Db = PrismaService | Prisma.TransactionClient;

/**
 * The club role a user has, or a 404: someone outside a club cannot even
 * learn that it exists.
 */
export async function requireClubRole(
  tx: Db,
  clubId: number,
  userId: number,
): Promise<ClubRole> {
  const member = await tx.clubMember.findUnique({
    where: { clubId_userId: { clubId, userId } },
    select: { role: true },
  });
  if (!member) throw new NotFoundException('Club not found');
  return member.role;
}

/** Staff roles act as coaches in the app, which needs the COACH user role */
export async function ensureCoachRole(tx: Db, userId: number) {
  const user = await tx.user.findUniqueOrThrow({
    where: { userId },
    select: { roles: true },
  });
  if (!user.roles.includes(UserRole.COACH)) {
    await tx.user.update({
      where: { userId },
      data: { roles: { push: UserRole.COACH } },
    });
  }
}

/**
 * Leaving a role behind: an athlete leaves the club's groups, an assistant
 * the groups entrusted to them.
 */
async function clearRoleData(
  tx: Db,
  clubId: number,
  userId: number,
  keep: ClubRole | null,
) {
  if (keep !== ClubRole.ATHLETE) {
    await tx.athleteGroupMember.deleteMany({
      where: { group: { clubId }, athlete: { userId } },
    });
  }
  if (keep !== ClubRole.ASSISTANT) {
    await tx.athleteGroupStaff.deleteMany({
      where: { group: { clubId }, userId },
    });
  }
}

/** A club as the service reads it; the controller adds whether it may grow */
export type ClubDetailCore = Omit<
  ClubDetailDto,
  'acceptsMembers' | 'capacity' | 'billing'
>;

@Injectable()
export class ClubService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly analytics?: AnalyticsService,
    @Optional() private readonly stripe?: StripeService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  /** Where nothing is sold, a club links its staff to every athlete */
  private get followAll(): boolean {
    return !this.stripe?.billingEnabled;
  }

  async listMine(userId: number): Promise<ClubSummaryDto[]> {
    const memberships = await this.prisma.clubMember.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: {
        role: true,
        club: {
          select: {
            clubId: true,
            name: true,
            description: true,
            _count: { select: { members: true } },
          },
        },
      },
    });
    return memberships.map(({ role, club }) => ({
      clubId: club.clubId,
      name: club.name,
      description: club.description,
      role,
      memberCount: isClubStaff(role) ? club._count.members : null,
    }));
  }

  async create(userId: number, dto: CreateClubDto): Promise<ClubSummaryDto> {
    const club = await this.prisma.$transaction(async (tx) => {
      await ensureCoachRole(tx, userId);
      return tx.club.create({
        data: {
          name: dto.name,
          description: dto.description || null,
          members: { create: { userId, role: ClubRole.OWNER } },
        },
        select: { clubId: true, name: true, description: true },
      });
    });
    await this.analytics?.capture(userId, 'club_created');
    return { ...club, role: ClubRole.OWNER, memberCount: 1 };
  }

  async get(userId: number, clubId: number): Promise<ClubDetailCore> {
    const role = await requireClubRole(this.prisma, clubId, userId);
    const club = await this.prisma.club.findUniqueOrThrow({
      where: { clubId },
      select: {
        clubId: true,
        name: true,
        description: true,
        members: {
          orderBy: { createdAt: 'asc' },
          select: {
            role: true,
            createdAt: true,
            user: {
              select: {
                userId: true,
                firstName: true,
                lastName: true,
                email: true,
                athlete: { select: { athleteId: true } },
                athleteGroupStaff: {
                  where: { group: { clubId } },
                  select: { athleteGroupId: true },
                },
              },
            },
          },
        },
      },
    });

    // Athletes see the staff only. An assistant sees the athletes of the
    // groups entrusted to them, the ones the club lets them follow.
    const follows = isClubStaff(role)
      ? await this.prisma.$transaction((tx) => clubFollows(tx, clubId, userId))
      : new Map<number, ClubFollow>();
    let visibleAthletes: Set<number> | null = null;
    if (role === ClubRole.ATHLETE) {
      visibleAthletes = new Set();
    } else if (role === ClubRole.ASSISTANT) {
      visibleAthletes = new Set(follows.keys());
    }

    const members: ClubMemberDto[] = club.members
      .filter(
        (member) =>
          member.role !== ClubRole.ATHLETE ||
          member.user.userId === userId ||
          !visibleAthletes ||
          (member.user.athlete &&
            visibleAthletes.has(member.user.athlete.athleteId)),
      )
      .map((member) => ({
        userId: member.user.userId,
        firstName: member.user.firstName,
        lastName: member.user.lastName,
        email: isClubStaff(role) ? member.user.email : null,
        role: member.role,
        athleteId: member.user.athlete?.athleteId ?? null,
        groupIds: member.user.athleteGroupStaff.map(
          (staff) => staff.athleteGroupId,
        ),
        joinedAt: member.createdAt,
        follow:
          member.role === ClubRole.ATHLETE && member.user.athlete
            ? (follows.get(member.user.athlete.athleteId) ?? null)
            : null,
      }));

    return {
      clubId: club.clubId,
      name: club.name,
      description: club.description,
      role,
      memberCount: isClubStaff(role) ? club.members.length : null,
      members,
    };
  }

  /**
   * A coach of the club starts following one of its athletes individually.
   * `admit` checks the coach's limit first (and may start their trial), once
   * the pair is known to be allowed and not linked yet.
   */
  async follow(
    userId: number,
    clubId: number,
    athleteId: number,
    admit: () => Promise<void>,
  ): Promise<void> {
    const pair = { userId, athleteId };
    const follows = await this.prisma.$transaction((tx) =>
      clubFollows(tx, clubId, userId),
    );
    const current = follows.get(athleteId);
    if (current === undefined) {
      throw new ForbiddenException('You cannot follow this athlete');
    }
    if (current !== 'none') return;
    await admit();
    try {
      await this.prisma.$transaction((tx) =>
        followClubAthlete(tx, clubId, pair),
      );
    } catch (error) {
      if (error instanceof ClubFollowRefused) {
        throw new ForbiddenException('You cannot follow this athlete');
      }
      throw error;
    }
  }

  /** Stops following an athlete through the club */
  async unfollow(
    userId: number,
    clubId: number,
    athleteId: number,
  ): Promise<void> {
    const role = await requireClubRole(this.prisma, clubId, userId);
    if (!isClubStaff(role)) throw new ForbiddenException();
    await endingCoaching(this.prisma, this.events, async (tx, ended) => {
      ended.push(
        ...(await unfollowClubAthlete(tx, clubId, { userId, athleteId })),
      );
    });
  }

  async update(
    userId: number,
    clubId: number,
    dto: UpdateClubDto,
  ): Promise<ClubDetailCore> {
    const role = await requireClubRole(this.prisma, clubId, userId);
    if (!isClubAdmin(role)) {
      throw new ForbiddenException('Only the club admins can edit the club');
    }
    await this.prisma.club.update({
      where: { clubId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.description !== undefined && {
          description: dto.description || null,
        }),
      },
    });
    return this.get(userId, clubId);
  }

  async requireOwner(userId: number, clubId: number): Promise<void> {
    const role = await requireClubRole(this.prisma, clubId, userId);
    if (role !== ClubRole.OWNER) {
      throw new ForbiddenException('Only the owner can delete the club');
    }
  }

  /** Callers stop the club's sessions first (ClubSessionService.stopAll) */
  async delete(userId: number, clubId: number): Promise<void> {
    await this.requireOwner(userId, clubId);
    await endingCoaching(this.prisma, this.events, async (tx, ended) => {
      ended.push(...(await dissolveClubAccess(tx, clubId)));
      await tx.club.delete({ where: { clubId } });
    });
  }

  /**
   * The owner manages admins; admins manage everyone else. Nobody changes
   * the owner but through a transfer.
   */
  private assertCanManage(
    actorRole: ClubRole,
    targetRole: ClubRole,
    newRole?: ClubRole,
  ) {
    if (!isClubAdmin(actorRole)) {
      throw new ForbiddenException('Only the club admins manage members');
    }
    if (targetRole === ClubRole.OWNER) {
      throw new ForbiddenException('The owner changes through a transfer');
    }
    const touchesAdmin =
      targetRole === ClubRole.ADMIN || newRole === ClubRole.ADMIN;
    if (touchesAdmin && actorRole !== ClubRole.OWNER) {
      throw new ForbiddenException('Only the owner manages the admins');
    }
  }

  async updateMemberRole(
    actorUserId: number,
    clubId: number,
    targetUserId: number,
    newRole: ClubRole,
  ): Promise<ClubDetailCore> {
    if (newRole === ClubRole.OWNER) {
      throw new BadRequestException('Transfer the club to change its owner');
    }
    await endingCoaching(this.prisma, this.events, async (tx, ended) => {
      const actorRole = await requireClubRole(tx, clubId, actorUserId);
      const targetRole = await requireClubRole(tx, clubId, targetUserId);
      this.assertCanManage(actorRole, targetRole, newRole);
      if (targetRole === newRole) return;
      // The coaches see an athlete's training: that is the athlete's choice,
      // made by joining with an athlete link or invitation
      if (newRole === ClubRole.ATHLETE) {
        throw new BadRequestException(
          'This member has to leave the club, then join it as an athlete',
        );
      }
      await ensureCoachRole(tx, targetUserId);
      await tx.clubMember.update({
        where: { clubId_userId: { clubId, userId: targetUserId } },
        data: { role: newRole },
      });
      await clearRoleData(tx, clubId, targetUserId, newRole);
      ended.push(...(await syncClubAccess(tx, clubId, this.followAll)));
    });
    return this.get(actorUserId, clubId);
  }

  /** An admin removes a member, or a member leaves (targetUserId = self). */
  async removeMember(
    actorUserId: number,
    clubId: number,
    targetUserId: number,
  ): Promise<void> {
    await endingCoaching(this.prisma, this.events, async (tx, ended) => {
      const actorRole = await requireClubRole(tx, clubId, actorUserId);
      const targetRole = await requireClubRole(tx, clubId, targetUserId);
      if (actorUserId === targetUserId) {
        if (targetRole === ClubRole.OWNER) {
          throw new BadRequestException(
            'Transfer the club to another member before leaving it',
          );
        }
      } else {
        this.assertCanManage(actorRole, targetRole);
      }
      await clearRoleData(tx, clubId, targetUserId, null);
      await tx.clubMember.delete({
        where: { clubId_userId: { clubId, userId: targetUserId } },
      });
      ended.push(...(await syncClubAccess(tx, clubId, this.followAll)));
    });
  }

  /** The owner hands the club to a staff member and becomes an admin. */
  async transfer(
    actorUserId: number,
    clubId: number,
    targetUserId: number,
  ): Promise<ClubDetailCore> {
    await endingCoaching(this.prisma, this.events, async (tx, ended) => {
      const actorRole = await requireClubRole(tx, clubId, actorUserId);
      if (actorRole !== ClubRole.OWNER) {
        throw new ForbiddenException('Only the owner can transfer the club');
      }
      if (actorUserId === targetUserId) {
        throw new BadRequestException('You already own this club');
      }
      const targetRole = await requireClubRole(tx, clubId, targetUserId);
      if (!isClubStaff(targetRole)) {
        throw new BadRequestException('Transfer the club to a coach');
      }
      await ensureCoachRole(tx, targetUserId);
      await tx.clubMember.update({
        where: { clubId_userId: { clubId, userId: targetUserId } },
        data: { role: ClubRole.OWNER },
      });
      await tx.clubMember.update({
        where: { clubId_userId: { clubId, userId: actorUserId } },
        data: { role: ClubRole.ADMIN },
      });
      await clearRoleData(tx, clubId, targetUserId, ClubRole.OWNER);
      ended.push(...(await syncClubAccess(tx, clubId, this.followAll)));
    });
    return this.get(actorUserId, clubId);
  }
}
