import { Injectable, Logger } from '@nestjs/common';

import { EquipmentType } from '@openathlete/database';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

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
        retiredAt: null,
        sports: { has: activity.sport },
      },
      orderBy: { createdAt: 'asc' },
      select: { equipmentId: true, type: true },
    });
    if (defaults.length === 0) return;

    // The primary is the bike when one is a default, otherwise the oldest
    // default (chronological order above)
    const primary =
      defaults.find((d) => d.type === EquipmentType.BIKE)?.equipmentId ??
      defaults[0].equipmentId;

    // Only while the activity is still without equipment — the condition
    // lives in the write itself (atomic gate on equipmentId IS NULL), not in
    // a separate read, so a choice made meanwhile is never overwritten
    // (#266 review point 7)
    const gated = await this.prisma.eventActivity.updateMany({
      where: { eventActivityId: ctx.eventActivityId, equipmentId: null },
      data: { equipmentId: primary },
    });
    if (gated.count === 0) return; // the athlete chose meanwhile

    await this.prisma.eventActivityEquipment.createMany({
      data: defaults.map((d) => ({
        eventActivityId: ctx.eventActivityId,
        equipmentId: d.equipmentId,
      })),
      skipDuplicates: true,
    });
    this.logger.debug(
      `Equipment [${defaults.map((d) => d.equipmentId).join(', ')}] attached to activity ${ctx.eventActivityId}`,
    );
  }
}
