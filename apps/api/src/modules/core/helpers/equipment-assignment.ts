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
    orderBy: { equipmentId: 'asc' },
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

/**
 * Swaps ONLY the primary equipment of an activity (legacy single-equipment
 * edit): ensures the pivot row for the new primary exists, and never touches
 * the other pieces the activity carries (#266 review point 1 — the web form
 * only knows about one slot, and editing it used to wipe chains and
 * cassettes). Clearing the primary (null) detaches nothing: the other pieces
 * stay attached. The legacy column itself is written by the caller.
 */
export async function ensurePrimaryEquipmentPivot(
  prisma: PrismaService,
  athleteId: number,
  eventActivityId: number,
  equipmentId: number | null,
): Promise<void> {
  if (equipmentId == null) return;
  const owned = await prisma.equipment.findFirst({
    where: { equipmentId, athleteId },
    select: { equipmentId: true },
  });
  if (!owned) {
    throw new BadRequestException(
      "The equipment does not belong to the activity's athlete",
    );
  }
  await prisma.eventActivityEquipment.upsert({
    where: {
      eventActivityId_equipmentId: { eventActivityId, equipmentId },
    },
    create: { eventActivityId, equipmentId },
    update: {},
  });
}
