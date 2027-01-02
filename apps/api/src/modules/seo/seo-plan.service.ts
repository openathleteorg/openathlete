import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { SEOPlanData, seoPlanDataSchema } from '@openathlete/shared';

import { PrismaService } from '../prisma/services/prisma.service';

@Injectable()
export class SeoPlanService {
  private readonly logger = new Logger(SeoPlanService.name);

  constructor(private readonly prisma: PrismaService) {}

  async createTemporaryPlan(planData: unknown): Promise<{ token: string }> {
    // Validate plan data
    const validationResult = seoPlanDataSchema.safeParse(planData);
    if (!validationResult.success) {
      throw new BadRequestException(
        `Invalid plan data: ${validationResult.error.message}`,
      );
    }

    const validatedPlanData = validationResult.data;

    // Create temporary plan with 7 days expiration
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const temporaryPlan = await this.prisma.temporaryTrainingPlan.create({
      data: {
        planData: validatedPlanData,
        expiresAt,
      },
    });

    return { token: temporaryPlan.id };
  }

  async getTemporaryPlan(token: string): Promise<SEOPlanData> {
    const temporaryPlan = await this.prisma.temporaryTrainingPlan.findUnique({
      where: { id: token },
    });

    if (!temporaryPlan) {
      throw new NotFoundException('Plan not found');
    }

    // Check if expired
    if (new Date() > temporaryPlan.expiresAt) {
      throw new NotFoundException('Plan has expired');
    }

    // Check if already imported
    if (temporaryPlan.importedAt) {
      throw new BadRequestException('Plan has already been imported');
    }

    // Validate and return plan data
    const validationResult = seoPlanDataSchema.safeParse(
      temporaryPlan.planData,
    );
    if (!validationResult.success) {
      throw new BadRequestException('Invalid plan data stored');
    }

    return validationResult.data;
  }

  /** Taken before anything is written, so that one import runs at a time */
  async claimImport(token: string): Promise<void> {
    const { count } = await this.prisma.temporaryTrainingPlan.updateMany({
      where: { id: token, importedAt: null },
      data: { importedAt: new Date() },
    });
    if (count === 0) {
      throw new BadRequestException('Plan has already been imported');
    }
  }

  /** The import failed: the user may try again */
  async releaseImport(token: string): Promise<void> {
    await this.prisma.temporaryTrainingPlan.updateMany({
      where: { id: token },
      data: { importedAt: null },
    });
  }

  /** Nobody can import them any more. Idempotent across containers */
  @Cron('50 3 * * *', { timeZone: 'UTC' })
  async deleteExpired(): Promise<void> {
    try {
      const { count } = await this.prisma.temporaryTrainingPlan.deleteMany({
        where: { expiresAt: { lt: new Date() } },
      });
      if (count) this.logger.log(`Deleted ${count} expired website plan(s)`);
    } catch (error) {
      this.logger.error('Website plan cleanup failed', error);
    }
  }
}
