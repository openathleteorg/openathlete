import { z } from 'zod';

import { EQUIPMENT_TYPE, SPORT_TYPE } from '@openathlete/shared';

import { ToolContext, ToolError, athleteIdInput, run } from '../context';
import { localDate, localRange } from '../dates';
import { equipmentItemSchema, toEquipmentItem } from '../presenters';
import {
  READ_ONLY,
  ToolDeps,
  ToolRegistrar,
  WRITE,
  registerTool,
} from './deps';

/** Ten years: enough for the lifetime of any shoe or bike */
const MAX_USAGE_DAYS = 3660;

const listOutput = z.object({
  athleteId: z.number(),
  from: z.string().optional(),
  to: z.string().optional(),
  equipment: z.array(equipmentItemSchema()),
});

const equipmentOutput = z.object({
  athleteId: z.number(),
  equipment: equipmentItemSchema(),
});

const sportsInput = () =>
  z
    .array(z.nativeEnum(SPORT_TYPE))
    .min(1)
    .describe('Sports it is used for, e.g. ["RUNNING", "TRAIL_RUNNING"]');

/** The athlete owning a piece of gear the user may work on, or a ToolError */
async function ownerOf(ctx: ToolContext, deps: ToolDeps, equipmentId: number) {
  const equipment = await deps.prisma.equipment.findUnique({
    where: { equipmentId },
    select: { athleteId: true },
  });
  if (!equipment || !ctx.athleteIds.includes(equipment.athleteId)) {
    throw new ToolError(
      `Equipment ${equipmentId} not found: list_equipment lists the gear and its ids.`,
    );
  }
  return equipment.athleteId;
}

async function presentOne(
  ctx: ToolContext,
  deps: ToolDeps,
  athleteId: number,
  equipmentId: number,
) {
  const all = await deps.equipment.getMyEquipment(ctx.user, athleteId);
  const equipment = all.find((item) => item.equipmentId === equipmentId)!;
  return { athleteId, equipment: toEquipmentItem(equipment) };
}

export const registerEquipmentTools: ToolRegistrar = (server, ctx, deps) => {
  registerTool(
    server,
    'list_equipment',
    {
      title: 'List gear',
      description: `The athlete's gear (shoes and bikes) with the total km of the activities it is attached to, whether it is the default for its sports (attached to new activities automatically) and whether it is retired. With from (and optionally to, today by default), also the km and number of activities of each piece of gear between those dates, e.g. the km per bike this year.${ctx.healthFree ? '' : ' set_activity_equipment attaches gear to recorded activities.'}`,
      inputSchema: {
        athleteId: athleteIdInput,
        from: localDate()
          .optional()
          .describe('First day of the period to count km over, YYYY-MM-DD'),
        to: localDate()
          .optional()
          .describe('Last day of the period, YYYY-MM-DD; today by default'),
      },
      outputSchema: listOutput,
      annotations: READ_ONLY,
    },
    ({ athleteId, from, to }) =>
      run(listOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        if (to && !from) {
          throw new ToolError(
            'Pass from with to: the first day of the period.',
          );
        }
        const equipment = await deps.equipment.getMyEquipment(
          ctx.user,
          scope.athleteId,
        );
        if (!from) {
          return {
            athleteId: scope.athleteId,
            equipment: equipment.map((item) => toEquipmentItem(item)),
          };
        }
        const until = to ?? scope.today;
        const { start, end } = localRange(
          from,
          until,
          scope.timeZone,
          MAX_USAGE_DAYS,
        );
        const usage = await deps.equipment.usageBetween(
          equipment.map((item) => item.equipmentId),
          start,
          end,
        );
        return {
          athleteId: scope.athleteId,
          from,
          to: until,
          equipment: equipment.map((item) =>
            toEquipmentItem(
              item,
              usage.find((entry) => entry.equipmentId === item.equipmentId) ?? {
                distance: 0,
                activities: 0,
              },
            ),
          ),
        };
      }),
  );
};

export const registerEquipmentWriteTools: ToolRegistrar = (
  server,
  ctx,
  deps,
) => {
  registerTool(
    server,
    'create_equipment',
    {
      title: 'Add gear',
      description:
        'Adds a pair of shoes or a bike to the athlete. As the default for its sports, it is attached to their new activities automatically and replaces the previous default of those sports.',
      inputSchema: {
        athleteId: athleteIdInput,
        name: z.string().min(1).max(100).describe('E.g. "Pegasus 41"'),
        type: z.nativeEnum(EQUIPMENT_TYPE),
        sports: sportsInput(),
        isDefault: z
          .boolean()
          .optional()
          .describe(
            'Attach it to new activities of its sports (false by default)',
          ),
      },
      outputSchema: equipmentOutput,
      annotations: WRITE,
    },
    ({ athleteId, name, type, sports, isDefault }) =>
      run(equipmentOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const created = await deps.equipment.createEquipment(
          ctx.user,
          { name, type, sports, isDefault: isDefault ?? false },
          scope.athleteId,
        );
        return presentOne(ctx, deps, scope.athleteId, created.equipmentId);
      }),
  );

  registerTool(
    server,
    'update_equipment',
    {
      title: 'Change gear',
      description:
        'Renames a piece of gear, changes its sports, makes it the default for its sports (which replaces the previous default) or retires it. Retired gear keeps its activities and km but is never attached to new activities and stops being a default; retired: false, or making it the default, puts it back in use. Only the fields given change.',
      inputSchema: {
        equipmentId: z
          .number()
          .int()
          .positive()
          .describe('Id from list_equipment'),
        name: z.string().min(1).max(100).optional(),
        sports: sportsInput().optional(),
        isDefault: z.boolean().optional(),
        retired: z.boolean().optional(),
      },
      outputSchema: equipmentOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ equipmentId, ...changes }) =>
      run(equipmentOutput, async () => {
        const athleteId = await ownerOf(ctx, deps, equipmentId);
        await deps.equipment.updateEquipment(
          ctx.user,
          equipmentId,
          changes,
          athleteId,
        );
        return presentOne(ctx, deps, athleteId, equipmentId);
      }),
  );
};
