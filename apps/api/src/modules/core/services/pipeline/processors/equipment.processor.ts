import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { setActivityEquipment } from '../../../helpers/equipment-assignment';
import { ActivityPipelineContext, ActivityProcessor } from '../types';

/**
 * Attaches the athlete's default equipment for the activity's sport — the
 * bike, chain and cassette set as default for that sport — so their distance
 * adds up. An activity that already has equipment keeps it.
 */
@Injectable()
export class EquipmentProcessor implements ActivityProcessor {
  name = 'equipment';
  private readonly logger = new Logger(EquipmentProcessor.name);

  constructor(private readonly prisma: PrismaService) {}

  async run(ctx: ActivityPipelineContext) {
    const activity = await this.prisma.eventActivity.findUnique({
      where: { eventActivityId: ctx.eventActivityId },
      select: {
        equipmentId: true,
        sport: true,
        event: { select: { athleteId: true } },
      },
    });
    if (!activity?.event.athleteId || activity.equipmentId) return;

    // Every default for the sport is attached (bike + chain + cassette...)
    const defaults = await this.prisma.equipment.findMany({
      where: {
        athleteId: activity.event.athleteId,
        isDefault: true,
        sports: { has: activity.sport },
      },
      orderBy: { createdAt: 'asc' },
      select: { equipmentId: true },
    });
    if (defaults.length === 0) return;

    // Only if still without equipment: the athlete may have chosen some meanwhile
    const existing = await this.prisma.eventActivityEquipment.findFirst({
      where: { eventActivityId: ctx.eventActivityId },
      select: { eventActivityEquipmentId: true },
    });
    if (existing) return;

    await setActivityEquipment(
      this.prisma,
      activity.event.athleteId,
      ctx.eventActivityId,
      defaults.map((d) => d.equipmentId),
    );
    this.logger.debug(
      `Equipment [${defaults.map((d) => d.equipmentId).join(', ')}] attached to activity ${ctx.eventActivityId}`,
    );
  }
}
