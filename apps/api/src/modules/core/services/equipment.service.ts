import { Injectable, NotFoundException } from '@nestjs/common';

import { Equipment, EquipmentType, SportType } from '@openathlete/database';
import { CreateEquipmentDto, UpdateEquipmentDto } from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

@Injectable()
export class EquipmentService {
  constructor(private readonly prisma: PrismaService) {}

  async createEquipment(
    user: AuthUser,
    dto: CreateEquipmentDto,
  ): Promise<Equipment> {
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

    if (dto.isDefault) {
      await this.prisma.equipment.updateMany({
        where: {
          athleteId: athlete.athleteId,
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
            athleteId: athlete.athleteId,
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

    const equipment = await this.prisma.equipment.findFirst({
      where: {
        equipmentId: equipmentId,
        athleteId: athlete.athleteId,
      },
    });

    if (!equipment) {
      throw new NotFoundException('Equipment not found');
    }

    if (dto.isDefault) {
      await this.prisma.equipment.updateMany({
        where: {
          athleteId: athlete.athleteId,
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
        isDefault: dto.isDefault,
        distanceOffset: dto.distanceOffset,
      },
    });
  }

  async deleteEquipment(user: AuthUser, equipmentId: number): Promise<void> {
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

    const equipment = await this.prisma.equipment.findFirst({
      where: {
        equipmentId: equipmentId,
        athleteId: athlete.athleteId,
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

    const equipment = await this.prisma.equipment.findMany({
      where: {
        athleteId: athlete.athleteId,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
    // The distance comes from the activities it is attached to: moving it
    // to another activity, or deleting one, keeps the total right. Every
    // equipment carried by an activity counts (bike, chain, cassette...).
    const assignments = await this.prisma.eventActivityEquipment.findMany({
      where: { equipmentId: { in: equipment.map((e) => e.equipmentId) } },
      select: {
        equipmentId: true,
        eventActivity: { select: { distance: true } },
      },
    });
    const totals = new Map<number, number>();
    for (const assignment of assignments) {
      totals.set(
        assignment.equipmentId,
        (totals.get(assignment.equipmentId) ?? 0) +
          assignment.eventActivity.distance,
      );
    }
    return equipment.map((item) => ({
      ...item,
      // Career baseline (manual offset) + distance from attached activities
      totalDistance:
        (totals.get(item.equipmentId) ?? 0) + (item.distanceOffset ?? 0),
    }));
  }

  async getDefaultEquipmentForSport(
    user: AuthUser,
    sport: SportType,
  ): Promise<Equipment | null> {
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

    return await this.prisma.equipment.findFirst({
      where: {
        athleteId: athlete.athleteId,
        sports: {
          has: sport,
        },
        isDefault: true,
      },
    });
  }
}
