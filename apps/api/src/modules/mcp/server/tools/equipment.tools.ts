import { z } from 'zod';

import { EQUIPMENT_TYPE, SPORT_TYPE } from '@openathlete/shared';

import { ToolContext, ToolError, run } from '../context';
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

/**
 * The user's own athlete: gear is the athlete's to manage, so a coach works
 * on their own gear here, never on a coached athlete's
 */
async function ownAthlete(ctx: ToolContext) {
  const own = ctx.user.athlete?.athleteId;
  if (!own) {
    throw new ToolError(
      'Gear belongs to an athlete profile, and this account has none.',
    );
  }
  return ctx.athlete(own);
}

async function presentOne(
  ctx: ToolContext,
  deps: ToolDeps,
  athleteId: number,
  equipmentId: number,
) {
  const all = await deps.equipment.getMyEquipment(ctx.user);
  const equipment = all.find((item) => item.equipmentId === equipmentId)!;
  return { athleteId, equipment: toEquipmentItem(equipment) };
}

export const registerEquipmentTools: ToolRegistrar = (server, ctx, deps) => {
  registerTool(
    server,
    'list_equipment',
    {
      title: 'List gear',
      description: `Your own gear (shoes, bikes, chains and cassettes) with the total km of the activities it is attached to, whether it is the default for its sports (attached to new activities automatically) and whether it is retired. With from (and optionally to, today by default), also the km and number of activities of each piece of gear between those dates, e.g. the km per bike this year. A coach sees their own gear, not their athletes'.${ctx.mentionsWriteTools ? ' set_activity_equipment attaches gear to recorded activities.' : ''}`,
      inputSchema: {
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
    ({ from, to }) =>
      run(listOutput, async () => {
        const scope = await ownAthlete(ctx);
        if (to && !from) {
          throw new ToolError(
            'Pass from with to: the first day of the period.',
          );
        }
        const equipment = await deps.equipment.getMyEquipment(ctx.user);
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
        const usage = await deps.equipment.usageBetween(ctx.user, start, end);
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
        "Adds a pair of shoes, a bike, a chain or a cassette to your own gear; a coach cannot add gear to an athlete's. As the default for its type and sports, it is attached to their new activities automatically and replaces the previous default of that type for those sports.",
      inputSchema: {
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
    ({ name, type, sports, isDefault }) =>
      run(equipmentOutput, async () => {
        const scope = await ownAthlete(ctx);
        const created = await deps.equipment.createEquipment(ctx.user, {
          name,
          type,
          sports,
          isDefault: isDefault ?? false,
        });
        return presentOne(ctx, deps, scope.athleteId, created.equipmentId);
      }),
  );

  registerTool(
    server,
    'update_equipment',
    {
      title: 'Change gear',
      description:
        'Renames a piece of your own gear, changes its sports, makes it the default for its type and sports (which replaces the previous default of that type) or retires it. Retired gear keeps its activities and km but is never attached to new activities and stops being a default; retired: false, or making it the default, puts it back in use. Only the fields given change.',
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
        const scope = await ownAthlete(ctx);
        await deps.equipment.updateEquipment(ctx.user, equipmentId, changes);
        return presentOne(ctx, deps, scope.athleteId, equipmentId);
      }),
  );
};
