import { z } from 'zod';

import { EQUIPMENT_TYPE, SPORT_TYPE } from '@openathlete/shared';

import { setActivityEquipment } from '../../../core/helpers/equipment-assignment';
import { ToolError, athleteIdInput, run } from '../context';
import { READ_ONLY, ToolRegistrar, registerTool } from './deps';

/** Write tools: they replace part of a result instead of adding to it */
const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const equipmentShape = {
  equipmentId: z.number(),
  name: z.string(),
  type: z.string(),
  sports: z.array(z.string()),
  isDefault: z.boolean(),
  distanceOffset: z
    .number()
    .describe(
      'Manual career baseline in meters, added to the activity-computed total',
    ),
  totalDistance: z
    .number()
    .describe(
      'Distance covered with this equipment, in meters (baseline + activities)',
    ),
};

const listOutput = z.object({
  equipment: z.array(z.object(equipmentShape)),
});

const equipmentOutput = z.object(equipmentShape);

const assignedOutput = z.object({
  eventId: z.number(),
  assigned: z.array(
    z.object({
      equipmentId: z.number(),
      name: z.string(),
      type: z.string(),
    }),
  ),
});

export const registerEquipmentTools: ToolRegistrar = (server, ctx, deps) => {
  registerTool(
    server,
    'list_equipment',
    {
      title: 'List equipment',
      description:
        'The athlete inventory: bikes, shoes, chains, cassettes... with the sports each is used for, whether it is the default of its type for a sport, and the distance already covered with it (manual career baseline plus the sum of the activities carrying it). create_equipment adds one; set_activity_equipment attaches equipment to a recorded activity.',
      inputSchema: {
        athleteId: athleteIdInput,
      },
      outputSchema: listOutput,
      annotations: READ_ONLY,
    },
    async ({ athleteId }) =>
      run(listOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const equipment = await deps.prisma.equipment.findMany({
          where: { athleteId: scope.athleteId },
          orderBy: [{ type: 'asc' }, { createdAt: 'asc' }],
          select: {
            equipmentId: true,
            name: true,
            type: true,
            sports: true,
            isDefault: true,
            distanceOffset: true,
          },
        });
        // Distances come from the activities carrying each equipment
        const assignments = await deps.prisma.eventActivityEquipment.findMany({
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
        return {
          equipment: equipment.map((e) => ({
            ...e,
            totalDistance:
              (totals.get(e.equipmentId) ?? 0) + (e.distanceOffset ?? 0),
          })),
        };
      }),
  );

  registerTool(
    server,
    'create_equipment',
    {
      title: 'Add equipment',
      description:
        'Adds a bike, shoe, chain or cassette to the athlete inventory. isDefault attaches it automatically to every imported activity of its sports — one default per type and sport, so the bike, the chain and the indoor cassette can all be defaults at once. list_equipment shows the inventory; set_activity_equipment attaches equipment to a recorded activity.',
      inputSchema: {
        athleteId: athleteIdInput,
        name: z
          .string()
          .min(1)
          .max(100)
          .describe('E.g. "Van Rysel NCR", "Shimano 12-speed chain"'),
        type: z
          .nativeEnum(EQUIPMENT_TYPE)
          .describe('BIKE, SHOE, CHAIN or CASSETTE'),
        sports: z
          .array(z.nativeEnum(SPORT_TYPE))
          .min(1)
          .describe('Sports it is used for, e.g. ["CYCLING", "VIRTUAL_RIDE"]'),
        isDefault: z
          .boolean()
          .optional()
          .describe('Default: false. One default per type and sport'),
        distanceOffset: z
          .number()
          .min(0)
          .optional()
          .describe(
            'Manual career baseline in meters (e.g. mileage logged before OpenAthlete), added to the activity-computed total',
          ),
      },
      outputSchema: equipmentOutput,
      annotations: { ...WRITE, idempotentHint: false },
    },
    async ({ athleteId, name, type, sports, isDefault, distanceOffset }) =>
      run(equipmentOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        if (!scope.isSelf) {
          throw new ToolError(
            'Equipment can only be created on your own athlete profile.',
          );
        }
        const created = await deps.equipment.createEquipment(ctx.user, {
          name,
          type,
          sports,
          isDefault: isDefault ?? false,
          distanceOffset,
        });
        return {
          equipmentId: created.equipmentId,
          name: created.name,
          type: created.type,
          sports: created.sports,
          isDefault: created.isDefault,
          distanceOffset: created.distanceOffset ?? 0,
          totalDistance: created.distanceOffset ?? 0,
        };
      }),
  );

  registerTool(
    server,
    'set_activity_equipment',
    {
      title: 'Attach equipment to an activity',
      description:
        'Replaces the equipment carried by a recorded activity (bike, chain, cassette...): its distance then adds up to each of them. An empty list detaches everything. Imported activities already get the defaults of their sport; use this to correct one. list_equipment shows the ids.',
      inputSchema: {
        eventId: z
          .number()
          .int()
          .positive()
          .describe('The event of the activity — get_calendar lists the ids'),
        equipmentIds: z
          .array(z.number().int().positive())
          .describe('Ids from list_equipment; [] detaches everything'),
      },
      outputSchema: assignedOutput,
      annotations: WRITE,
    },
    async ({ eventId, equipmentIds }) =>
      run(assignedOutput, async () => {
        // The event decides whose equipment is attached, and checks access
        const scope = await ctx.athleteOfEvent(eventId);
        const activity = await deps.prisma.eventActivity.findFirst({
          where: { eventId },
          select: { eventActivityId: true },
        });
        if (!activity) {
          throw new ToolError(
            `Event ${eventId} is not an activity: only recorded activities carry equipment.`,
          );
        }
        await setActivityEquipment(
          deps.prisma,
          scope.athleteId,
          activity.eventActivityId,
          equipmentIds,
        );
        const assigned = await deps.prisma.eventActivityEquipment.findMany({
          where: { eventActivityId: activity.eventActivityId },
          orderBy: { equipmentId: 'asc' },
          select: {
            equipment: {
              select: { equipmentId: true, name: true, type: true },
            },
          },
        });
        return {
          eventId,
          assigned: assigned.map((a) => a.equipment),
        };
      }),
  );
};
