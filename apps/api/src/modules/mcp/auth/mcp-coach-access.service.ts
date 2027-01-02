import { Injectable, NotFoundException } from '@nestjs/common';

import { McpCoachAccessDto } from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * Which coaches' AI assistants may use the athlete's data: the athlete says
 * so for each coach, and nobody is allowed until they do. It is enforced in
 * McpAuthService.authenticate, and has nothing to do with the agents the
 * athlete connects to their own account.
 */
@Injectable()
export class McpCoachAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every coach of the athlete, allowed or not */
  async list(user: AuthUser): Promise<McpCoachAccessDto[]> {
    const athleteId = this.ownAthleteId(user);
    const coaches = await this.prisma.user.findMany({
      where: { coachAthletes: { some: { athleteId } } },
      select: {
        userId: true,
        firstName: true,
        lastName: true,
        mcpCoachAccesses: { where: { athleteId }, select: { grantedAt: true } },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { userId: 'asc' }],
    });
    return coaches.map(({ userId, mcpCoachAccesses, ...name }) => ({
      coachUserId: userId,
      ...name,
      grantedAt: mcpCoachAccesses[0]?.grantedAt ?? null,
    }));
  }

  async allow(
    user: AuthUser,
    coachUserId: number,
  ): Promise<McpCoachAccessDto[]> {
    const athleteId = this.ownAthleteId(user);
    await this.prisma.$transaction(async (tx) => {
      // Locks the link: if it is being ended at the same time, either this
      // sees it gone, or the clean-up that follows sees the new access
      const links = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM coach_athlete
        WHERE user_id = ${coachUserId} AND athlete_id = ${athleteId}
        FOR SHARE`;
      if (links.length === 0) {
        throw new NotFoundException('This user is not one of your coaches');
      }
      await tx.mcpCoachAccess.upsert({
        where: { athleteId_coachUserId: { athleteId, coachUserId } },
        create: { athleteId, coachUserId },
        update: {},
      });
    });
    return this.list(user);
  }

  /** Takes effect on the next request; works when nothing was allowed */
  async withdraw(
    user: AuthUser,
    coachUserId: number,
  ): Promise<McpCoachAccessDto[]> {
    await this.prisma.mcpCoachAccess.deleteMany({
      where: { athleteId: this.ownAthleteId(user), coachUserId },
    });
    return this.list(user);
  }

  private ownAthleteId(user: AuthUser): number {
    if (!user.athlete) throw new NotFoundException('Athlete not found');
    return user.athlete.athleteId;
  }
}
