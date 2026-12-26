import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Equipment, EquipmentType, SportType } from '@openathlete/database';
import { CreateEquipmentDto, UpdateEquipmentDto } from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** Distance and activity count of one piece of equipment over a period */
export type EquipmentUsage = {
  equipmentId: number;
  distance: number;
  activities: number;
};

function retiredAtAfter(
  equipment: Equipment,
  dto: UpdateEquipmentDto,
): Date | null {
  if (dto.retired) return equipment.retiredAt ?? new Date();
  // Making retired gear the default puts it back in use
  if (dto.retired === false || dto.isDefault) return null;
  return equipment.retiredAt;
}

/**
 * The user's own equipment. Every method acts on the user's athlete, never
 * on a coached athlete's: gear stays the athlete's to manage.
 */
@Injectable()
export class EquipmentService {
  constructor(private readonly prisma: PrismaService) {}

  async createEquipment(
    user: AuthUser,
    dto: CreateEquipmentDto,
  ): Promise<Equipment> {
    const ownerId = await this.ownAthleteId(user);

    if (dto.isDefault) {
      await this.prisma.equipment.updateMany({
        where: {
          athleteId: ownerId,
          sports: {
            hasSome: dto.sports,
          },
          // One default per type and sport: a default bike does not un-default
          // the default chain or cassette of the same sport
          type: dto.type as EquipmentType,
          isDefault: true,
        },
        data: {
          isDefault: false,
        },
      });
    }

    return await this.prisma.equipment.create({
      data: {
        name: dto.name,
        type: dto.type as EquipmentType,
        sports: dto.sports as SportType[],
        isDefault: dto.isDefault,
        distanceOffset: dto.distanceOffset,
        athlete: {
          connect: {
            athleteId: ownerId,
          },
        },
      },
    });
  }

  async updateEquipment(
    user: AuthUser,
    equipmentId: number,
    dto: UpdateEquipmentDto,
  ): Promise<Equipment> {
    const ownerId = await this.ownAthleteId(user);

    const equipment = await this.prisma.equipment.findFirst({
      where: {
        equipmentId: equipmentId,
        athleteId: ownerId,
      },
    });

    if (!equipment) {
      throw new NotFoundException('Equipment not found');
    }

    if (dto.retired && dto.isDefault) {
      throw new BadRequestException(
        'Retired equipment cannot be the default: retire it or make it the default, not both',
      );
    }
    const retiredAt = retiredAtAfter(equipment, dto);

    if (
      !retiredAt &&
      (dto.isDefault ?? equipment.isDefault) &&
      (dto.isDefault || dto.sports)
    ) {
      await this.prisma.equipment.updateMany({
        where: {
          athleteId: ownerId,
          equipmentId: {
            not: equipmentId,
          },
          sports: {
            hasSome: dto.sports || equipment.sports,
          },
          // One default per type and sport: a default bike does not un-default
          // the default chain or cassette of the same sport
          type: (dto.type ?? equipment.type) as EquipmentType,
          isDefault: true,
        },
        data: {
          isDefault: false,
        },
      });
    }

    return await this.prisma.equipment.update({
      where: {
        equipmentId: equipmentId,
      },
      data: {
        name: dto.name,
        type: dto.type as EquipmentType,
        sports: dto.sports as SportType[],
        isDefault: retiredAt ? false : dto.isDefault,
        distanceOffset: dto.distanceOffset,
        retiredAt,
      },
    });
  }

  async deleteEquipment(user: AuthUser, equipmentId: number): Promise<void> {
    const ownerId = await this.ownAthleteId(user);

    const equipment = await this.prisma.equipment.findFirst({
      where: {
        equipmentId: equipmentId,
        athleteId: ownerId,
      },
    });

    if (!equipment) {
      throw new NotFoundException('Equipment not found');
    }

    await this.prisma.equipment.delete({
      where: {
        equipmentId: equipmentId,
      },
    });
  }

  async getMyEquipment(user: AuthUser): Promise<Equipment[]> {
    const ownerId = await this.ownAthleteId(user);

    const equipment = await this.prisma.equipment.findMany({
      where: {
        athleteId: ownerId,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
    // Career distance is read from the pivot (event_activity_equipment), so a
    // piece carried as a secondary (chain, cassette...) accrues its rides'
    // distance too — not just the legacy equipmentId column (#336 blocker 1).
    // Moving an activity, or deleting one, keeps the total right.
    const assignments = await this.prisma.eventActivityEquipment.findMany({
      where: { equipmentId: { in: equipment.map((e) => e.equipmentId) } },
      select: {
        equipmentId: true,
        eventActivity: { select: { distance: true } },
      },
    });
    const carriedDistance = new Map<number, number>();
    for (const row of assignments) {
      carriedDistance.set(
        row.equipmentId,
        (carriedDistance.get(row.equipmentId) ?? 0) +
          row.eventActivity.distance,
      );
    }
    return equipment.map((item) => ({
      ...item,
      // Career baseline (manual offset) + distance from attached activities
      totalDistance:
        (carriedDistance.get(item.equipmentId) ?? 0) +
        (item.distanceOffset ?? 0),
    }));
  }

  /**
   * Distance (meters) and activity count of each piece of the user's
   * equipment over activities started between `start` and `end`, both included
   */
  async usageBetween(
    user: AuthUser,
    start: Date,
    end: Date,
  ): Promise<EquipmentUsage[]> {
    const ownerId = await this.ownAthleteId(user);
    // Usage is read from the pivot (event_activity_equipment) so secondary
    // equipment (chain, cassette...) counts too, not just the legacy slot
    // (#336 blocker 1).
    const assignments = await this.prisma.eventActivityEquipment.findMany({
      where: {
        equipment: { athleteId: ownerId },
        eventActivity: { event: { startDate: { gte: start, lte: end } } },
      },
      select: {
        equipmentId: true,
        eventActivity: { select: { distance: true } },
      },
    });
    const byEquipment = new Map<
      number,
      { distance: number; activities: number }
    >();
    for (const row of assignments) {
      const entry = byEquipment.get(row.equipmentId) ?? {
        distance: 0,
        activities: 0,
      };
      entry.distance += row.eventActivity.distance;
      entry.activities += 1;
      byEquipment.set(row.equipmentId, entry);
    }
    return Array.from(byEquipment, ([equipmentId, v]) => ({
      equipmentId,
      distance: v.distance,
      activities: v.activities,
    }));
  }

  async getDefaultEquipmentForSport(
    user: AuthUser,
    sport: SportType,
  ): Promise<Equipment | null> {
    const ownerId = await this.ownAthleteId(user);

    return await this.prisma.equipment.findFirst({
      where: {
        athleteId: ownerId,
        // Distance-tracking gear only (SHOE/BIKE); never a CHAIN/CASSETTE.
        type: { in: [EquipmentType.SHOE, EquipmentType.BIKE] },
        sports: {
          has: sport,
        },
        isDefault: true,
        retiredAt: null,
      },
    });
  }

  private async ownAthleteId(user: AuthUser): Promise<number> {
    const athlete = await this.prisma.athlete.findFirst({
      where: {
        user: {
          userId: user.userId,
        },
      },
      select: {
        athleteId: true,
      },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }
    return athlete.athleteId;
  }
}
