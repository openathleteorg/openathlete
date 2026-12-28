import { BadRequestException } from '@nestjs/common';

import { EquipmentType } from '@openathlete/database';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * What an activity was done with: a bike before shoes. Parts and accessories
 * (a cassette, a chain...) are carried by it, and are never the equipment
 * shown on the activity or edited by its single-equipment field.
 */
export const primaryEquipmentId = (
  equipment: { equipmentId: number; type: EquipmentType }[],
): number | null =>
  (
    equipment.find((e) => e.type === EquipmentType.BIKE) ??
    equipment.find((e) => e.type === EquipmentType.SHOE)
  )?.equipmentId ?? null;

/**
 * Replaces the equipment carried by an activity.
 *
 * The join table event_activity_equipment is the source of truth; the legacy
 * event_activity.equipment_id column is kept in sync with the primary
 * equipment (`primaryEquipmentId`) so the readers that still use it keep
 * working. An empty list detaches everything.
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
      data: { equipmentId: primaryEquipmentId(owned) },
    }),
  ]);
}

/**
 * Swaps the primary equipment of an activity (legacy single-equipment edit):
 * ensures the pivot row for the new primary exists, removes the previous
 * primary's pivot row so it stops accruing distance as a phantom secondary
 * (#336 blocker 2), and never touches the other pieces the activity carries
 * (#266 review point 1 — the web form only knows about one slot, and editing
 * it used to wipe chains and cassettes). Clearing the primary (null) detaches
 * the previous primary but keeps the other pieces. The previous primary is
 * passed by the caller, because the legacy column is already overwritten by
 * the time this runs; the legacy column itself is written by the caller.
 */
export async function ensurePrimaryEquipmentPivot(
  prisma: PrismaService,
  athleteId: number,
  eventActivityId: number,
  equipmentId: number | null,
  previousEquipmentId: number | null = null,
): Promise<void> {
  if (equipmentId != null) {
    const owned = await prisma.equipment.findFirst({
      where: { equipmentId, athleteId },
      select: { equipmentId: true, type: true },
    });
    if (!owned) {
      throw new BadRequestException(
        "The equipment does not belong to the activity's athlete",
      );
    }
    if (primaryEquipmentId([owned]) === null) {
      throw new BadRequestException(
        'Only a bike or shoes can be the main equipment of an activity',
      );
    }
  }
  // Nothing to do when there is no new primary and no previous one to detach
  if (equipmentId == null && previousEquipmentId == null) return;
  await prisma.$transaction(async (tx) => {
    // Detach the previous primary when it changes or is cleared, so it stops
    // accruing distance (#336 blocker 2); every other piece stays attached.
    if (previousEquipmentId != null && previousEquipmentId !== equipmentId) {
      await tx.eventActivityEquipment.deleteMany({
        where: { eventActivityId, equipmentId: previousEquipmentId },
      });
    }
    if (equipmentId != null) {
      await tx.eventActivityEquipment.upsert({
        where: {
          eventActivityId_equipmentId: { eventActivityId, equipmentId },
        },
        create: { eventActivityId, equipmentId },
        update: {},
      });
    }
  });
}
