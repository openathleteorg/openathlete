import { subject } from '@casl/ability';

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Athlete, InjuryStatus } from '@openathlete/database';
import {
  AthleteInjury,
  CreateInjuryDto,
  INJURY_STATUS,
  UpdateInjuryDto,
  painScoreFromOutOf10,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * The injury log. Rows came only from the activity feedback extraction until
 * athletes could record one by hand: both write the same table, one row per
 * report. The extraction only ever replaces the rows of its own activity, a
 * status changed by hand on those included.
 */
@Injectable()
export class InjuryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  /**
   * Get all injuries for the authenticated user or specific athlete
   */
  async getInjuries(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<AthleteInjury[]> {
    const targetAthleteId = await this.readableAthleteId(user, athleteId);

    const injuries = await this.prisma.athleteInjury.findMany({
      where: {
        athleteId: targetAthleteId,
      },
      orderBy: { updatedAt: 'desc' },
    });

    // Map Prisma injury_status to shared INJURY_STATUS enum
    const mappedInjuries = injuries.map((injury) => ({
      ...injury,
      status: injury.status as INJURY_STATUS,
    }));

    return mappedInjuries;
  }

  /**
   * Record an injury by hand. Manual rows carry no source activity, and are
   * kept as their own row even when an open entry names the same body part:
   * the log is a list of reports, not a case file.
   */
  async createInjury(
    user: AuthUser,
    dto: CreateInjuryDto,
    athleteId?: Athlete['athleteId'],
  ): Promise<AthleteInjury> {
    const targetAthleteId = await this.writableAthleteId(user, athleteId);

    const injury = await this.prisma.athleteInjury.create({
      data: {
        athleteId: targetAthleteId,
        location: dto.location,
        painScore: painScoreFromOutOf10(dto.painOutOf10),
        status: dto.status as InjuryStatus,
        context: dto.context,
      },
    });

    return { ...injury, status: injury.status as INJURY_STATUS };
  }

  /**
   * Change an entry: a pain score moving, a status progressing, a typo in the
   * location or the context.
   */
  async updateInjury(
    user: AuthUser,
    athleteInjuryId: AthleteInjury['athleteInjuryId'],
    dto: UpdateInjuryDto,
  ): Promise<AthleteInjury> {
    const injury = await this.writableInjury(user, athleteInjuryId);

    const updated = await this.prisma.athleteInjury.update({
      where: { athleteInjuryId: injury.athleteInjuryId },
      data: {
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.painOutOf10 !== undefined && {
          painScore: painScoreFromOutOf10(dto.painOutOf10),
        }),
        ...(dto.status !== undefined && {
          status: dto.status as InjuryStatus,
        }),
        ...(dto.context !== undefined && { context: dto.context }),
      },
    });

    return { ...updated, status: updated.status as INJURY_STATUS };
  }

  /**
   * Remove an entry recorded by mistake. The log holds reports, not history:
   * a wrong row is deleted, not closed.
   */
  async deleteInjury(
    user: AuthUser,
    athleteInjuryId: AthleteInjury['athleteInjuryId'],
  ): Promise<{ success: boolean }> {
    const injury = await this.writableInjury(user, athleteInjuryId);

    await this.prisma.athleteInjury.delete({
      where: { athleteInjuryId: injury.athleteInjuryId },
    });

    return { success: true };
  }

  /** The athlete whose log the user may read, with the caller's own as default */
  private async readableAthleteId(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<number> {
    const ability = await this.abilities.getFor({ user });

    if (!athleteId) {
      const own = await this.prisma.athlete.findFirst({
        where: { user: { userId: user.userId } },
        select: { athleteId: true },
      });

      if (!own) {
        throw new NotFoundException('Athlete not found');
      }

      return own.athleteId;
    }

    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }

    return athlete.athleteId;
  }

  /**
   * The athlete whose log the user may write. CASL has no rule subject for
   * the injury rows themselves: access follows the athlete, as it does for
   * the metrics and the periods.
   */
  private async writableAthleteId(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<number> {
    const ability = await this.abilities.getFor({ user });

    const athlete = athleteId
      ? await this.prisma.athlete.findUnique({ where: { athleteId } })
      : await this.prisma.athlete.findFirst({
          where: { user: { userId: user.userId } },
        });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException(
        'Not allowed to record an injury for this athlete',
      );
    }

    return athlete.athleteId;
  }

  /** An entry the user may change, or 404 when it is not theirs to touch */
  private async writableInjury(
    user: AuthUser,
    athleteInjuryId: AthleteInjury['athleteInjuryId'],
  ) {
    const ability = await this.abilities.getFor({ user });

    const injury = await this.prisma.athleteInjury.findUnique({
      where: { athleteInjuryId },
    });

    if (!injury) {
      throw new NotFoundException('Injury not found');
    }

    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: injury.athleteId },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to change this injury');
    }

    return injury;
  }
}
