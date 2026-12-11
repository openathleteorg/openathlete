import { BadRequestException } from '@nestjs/common';

import { EquipmentType } from '@openathlete/database';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * Replaces the equipment carried by an activity.
 *
 * The join table event_activity_equipment is the source of truth; the legacy
 * event_activity.equipment_id column is kept in sync with the primary
 * equipment (a BIKE when one is requested, otherwise the first id) so the
 * readers that still use it keep working. An empty list detaches everything.
 *
 * Every requested equipment must belong to the athlete, otherwise the whole
 * call is rejected (nothing is written).
 */
export async function setActivityEquipment(
  prisma: PrismaService,
  athleteId: number,
  eventActivityId: number,
  equipmentIds: number[],
): Promise<void> {
  const uniqueIds = [...new Set(equipmentIds)];

  if (uniqueIds.length === 0) {
    await prisma.$transaction([
      prisma.eventActivityEquipment.deleteMany({
        where: { eventActivityId },
      }),
      prisma.eventActivity.update({
        where: { eventActivityId },
        data: { equipmentId: null },
      }),
    ]);
    return;
  }

  const owned = await prisma.equipment.findMany({
    where: { equipmentId: { in: uniqueIds }, athleteId },
    select: { equipmentId: true, type: true },
  });
  if (owned.length !== uniqueIds.length) {
    throw new BadRequestException(
      "The equipment does not belong to the activity's athlete",
    );
  }

  const primary =
    owned.find((e) => e.type === EquipmentType.BIKE)?.equipmentId ??
    owned[0].equipmentId;

  await prisma.$transaction([
    prisma.eventActivityEquipment.deleteMany({
      where: { eventActivityId },
    }),
    prisma.eventActivityEquipment.createMany({
      data: owned.map((e) => ({
        eventActivityId,
        equipmentId: e.equipmentId,
      })),
    }),
    prisma.eventActivity.update({
      where: { eventActivityId },
      data: { equipmentId: primary },
    }),
  ]);
}
