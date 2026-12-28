import { Injectable, NotFoundException } from '@nestjs/common';

import { Prisma, WorkoutBlock } from '@openathlete/database';
import type {
  CreateWorkoutBlockDto,
  CreateWorkoutStepDto,
  RenameWorkoutBlockDto,
  SPORT_TYPE,
  WorkoutBlockDto,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** The blocks of steps a user keeps for the session editor; theirs only */
@Injectable()
export class WorkoutBlockService {
  constructor(private readonly prisma: PrismaService) {}

  private toDto(block: WorkoutBlock): WorkoutBlockDto {
    return {
      workoutBlockId: block.workoutBlockId,
      name: block.name,
      sport: block.sport as SPORT_TYPE,
      steps: block.steps as unknown as CreateWorkoutStepDto[],
    };
  }

  async list(user: AuthUser): Promise<WorkoutBlockDto[]> {
    const blocks = await this.prisma.workoutBlock.findMany({
      where: { userId: user.userId },
      orderBy: [{ name: 'asc' }, { workoutBlockId: 'asc' }],
    });
    return blocks.map((block) => this.toDto(block));
  }

  async create(
    user: AuthUser,
    dto: CreateWorkoutBlockDto,
  ): Promise<WorkoutBlockDto> {
    const block = await this.prisma.workoutBlock.create({
      data: {
        name: dto.name,
        sport: dto.sport,
        steps: dto.steps as unknown as Prisma.InputJsonValue,
        userId: user.userId,
      },
    });
    return this.toDto(block);
  }

  async rename(
    user: AuthUser,
    id: number,
    dto: RenameWorkoutBlockDto,
  ): Promise<void> {
    const { count } = await this.prisma.workoutBlock.updateMany({
      where: { workoutBlockId: id, userId: user.userId },
      data: { name: dto.name },
    });
    if (count === 0) throw new NotFoundException();
  }

  /** Sessions hold copies of the steps: they stay as they are */
  async remove(user: AuthUser, id: number): Promise<void> {
    const { count } = await this.prisma.workoutBlock.deleteMany({
      where: { workoutBlockId: id, userId: user.userId },
    });
    if (count === 0) throw new NotFoundException();
  }
}
