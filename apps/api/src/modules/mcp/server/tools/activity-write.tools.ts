import { z } from 'zod';

import { EVENT_TYPE, SPORT_TYPE } from '@openathlete/shared';

import { formatZoned } from 'src/common/utils/time-zone';

import { ToolContext, ToolError, run } from '../context';
import { rpeOutOfTen } from '../presenters';
import { confirmTokenProblem, issueConfirmToken } from './confirm-token';
import { ToolRegistrar, registerTool } from './deps';

/** What goes with a recorded activity when it is deleted */
const DELETED_WITH_IT = [
  'its training-load entries',
  'its records',
  'its feedback and its AI summary',
  'its weather and GPS normalization data',
  'its segments',
  'its comments',
];

const activityPreview = z.object({
  eventId: z.number(),
  name: z.string(),
  start: z.string(),
  sport: z.string(),
  distanceKm: z.number().nullable(),
  movingMinutes: z.number().nullable(),
  averageWatts: z.number().nullable(),
  normalizedWatts: z.number().nullable(),
});

const deleteActivityOutput = z.object({
  status: z.enum(['preview', 'deleted']),
  activities: z.array(activityPreview).optional(),
  alsoDeleted: z.array(z.string()).optional(),
  confirmToken: z.string().optional(),
  confirmExpiresAt: z.string().optional(),
  deleted: z.array(z.number()).optional(),
  failed: z
    .array(z.object({ eventId: z.number(), reason: z.string() }))
    .optional(),
});

const failures = () =>
  z.array(z.object({ eventId: z.number(), reason: z.string() }));

const updateActivityOutput = z.object({
  activity: z.object({
    eventId: z.number(),
    name: z.string(),
    sport: z.string(),
    rpe: z.number().optional(),
    description: z.string().nullable(),
    equipmentId: z.number().nullable(),
  }),
});

const setEquipmentOutput = z.object({
  equipmentId: z.number().nullable(),
  updated: z.array(z.number()),
  failed: failures(),
});

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Recorded activities are the athlete's history: CASL lets a coach manage an
 * athlete's events, but these tools act only on the user's own activities
 */
function ownAthleteId(ctx: ToolContext, tool: string): number {
  const own = ctx.user.athlete?.athleteId;
  if (!own) {
    throw new ToolError(
      `${tool} acts on your own recorded activities: this account has no athlete profile.`,
    );
  }
  return own;
}

export const registerActivityWriteTools: ToolRegistrar = (
  server,
  ctx,
  deps,
) => {
  registerTool(
    server,
    'delete_activity',
    {
      title: 'Delete recorded activities',
      description:
        'Deletes recorded activities, in two steps. First call, without confirmToken: nothing is deleted; the tool previews each activity and returns a confirmToken valid for 10 minutes. Second call, with that token and the same eventIds: each activity is deleted, one by one, together with its training load, records, feedback, weather, GPS normalization and segments. The result reports which ids were deleted and which failed: a failure does not undo the ones already deleted, so retry the failed ids alone. Only the athlete who recorded an activity may delete it through this tool; a coach is refused. The token binds the exact list of ids: previewing one set and deleting another is refused. Planned sessions are not recorded activities: delete_sessions deletes those.',
      inputSchema: {
        eventIds: z
          .array(z.number().int().positive())
          .min(1)
          .max(50)
          .describe('Ids of the recorded activities to delete, at most 50'),
        confirmToken: z
          .string()
          // A token sealing a full 50-id batch runs past 500 characters:
          // capping below what the tool itself issues would deadlock the
          // confirm step, so the cap stays well above the longest token
          .max(4096)
          .optional()
          .describe('The token of a preview call; omit it to preview'),
      },
      outputSchema: deleteActivityOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        // A second call with the same token answers "not found"
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    ({ eventIds, confirmToken }) =>
      run(deleteActivityOutput, async () => {
        const secret = deps.config.get('JWT_SECRET_KEY');
        if (!secret) {
          throw new ToolError('The server has no signing secret configured.');
        }
        const ownId = ownAthleteId(ctx, 'delete_activity');
        // The own scope, for the time zone dates are read in: ctx.athlete()
        // without an id would fall back to a coached athlete, so the own id
        // is passed explicitly
        const scope = await ctx.athlete(ownId);
        const ids = [...new Set(eventIds)];
        const events = await deps.prisma.event.findMany({
          where: {
            eventId: { in: ids },
            athleteId: ownId,
            type: 'ACTIVITY',
          },
          include: {
            activity: {
              select: {
                sport: true,
                distance: true,
                movingTime: true,
                averageWatts: true,
                weightedAverageWatts: true,
              },
            },
          },
          orderBy: { startDate: 'asc' },
        });
        const found = new Set(events.map((event) => event.eventId));
        const missing = ids.filter((id) => !found.has(id));
        if (missing.length) {
          throw new ToolError(
            `${missing.join(', ')}: not found, not a recorded activity, or not one of your own. Only the athlete who recorded an activity may delete it through delete_activity. delete_sessions deletes planned sessions.`,
          );
        }
        if (!confirmToken) {
          const { token, expiresAt } = issueConfirmToken(
            secret,
            ctx.user.userId,
            ids,
          );
          return {
            status: 'preview' as const,
            activities: events.map((event) => ({
              eventId: event.eventId,
              name: event.name,
              start: formatZoned(event.startDate, scope.timeZone),
              sport: event.activity?.sport ?? 'UNKNOWN',
              distanceKm: event.activity
                ? Math.round((event.activity.distance / 1000) * 100) / 100
                : null,
              movingMinutes: event.activity
                ? Math.round(event.activity.movingTime / 60)
                : null,
              averageWatts: event.activity?.averageWatts ?? null,
              normalizedWatts: event.activity?.weightedAverageWatts ?? null,
            })),
            alsoDeleted: DELETED_WITH_IT,
            confirmToken: token,
            confirmExpiresAt: new Date(expiresAt).toISOString(),
          };
        }
        const problem = confirmTokenProblem(
          secret,
          confirmToken,
          ctx.user.userId,
          ids,
        );
        if (problem) {
          throw new ToolError(
            `Confirmation token ${problem}. Call delete_activity without confirmToken to preview and get a fresh token, then call it again with that token.`,
          );
        }
        // One delete per id, reported per id: a failure halfway does not
        // undo what went before, and the athlete sees exactly what remains.
        const deleted: number[] = [];
        const failed: { eventId: number; reason: string }[] = [];
        for (const eventId of ids) {
          try {
            await deps.events.deleteEvent(ctx.user, eventId);
            deleted.push(eventId);
          } catch (error) {
            failed.push({
              eventId,
              reason: error instanceof Error ? error.message : String(error),
            });
          }
        }
        return { status: 'deleted' as const, deleted, failed };
      }),
  );

  registerTool(
    server,
    'update_activity',
    {
      title: 'Edit a recorded activity',
      description:
        "Changes the name, sport, perceived effort, notes or gear of one of your own recorded activities; a coach cannot edit an athlete's. Only the fields given change. Changing the sport queues a recalculation of records and training load. Side effects that reach real people: description is posted as your message in the activity's thread, which your coaches read; setting rpe or description notifies your coaches; and rpe with description starts the AI feedback on the activity. Show the user what you will write and change it only once they agree. Use update_session for a planned session and set_activity_equipment for several activities at once.",
      inputSchema: {
        eventId: z
          .number()
          .int()
          .positive()
          .describe('Activity id from get_activities'),
        name: z.string().trim().min(1).max(100).optional(),
        sport: z.nativeEnum(SPORT_TYPE).optional(),
        rpe: z
          .number()
          .min(1)
          .max(10)
          .optional()
          .describe('Perceived effort, 1 (very easy) to 10 (maximal)'),
        description: z
          .string()
          .max(5000)
          .optional()
          .describe(
            "Activity notes, posted as your message in the activity's thread with your coaches. Pass an empty string to clear them",
          ),
        equipmentId: z
          .number()
          .int()
          .positive()
          .nullable()
          .optional()
          .describe('Id from list_equipment, or null to remove gear'),
      },
      outputSchema: updateActivityOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ eventId, rpe, ...changes }) =>
      run(updateActivityOutput, async () => {
        if (rpe === undefined && !Object.keys(changes).length) {
          throw new ToolError('Give at least one field to change.');
        }
        const activity = await deps.prisma.event.findFirst({
          where: {
            eventId,
            type: 'ACTIVITY',
            athleteId: ownAthleteId(ctx, 'update_activity'),
          },
          select: { eventId: true },
        });
        if (!activity) {
          throw new ToolError(
            'Recorded activity not found, or not one of your own: only the athlete who recorded an activity may edit it. Use update_session for a planned session.',
          );
        }
        const updated = await deps.events.updateEvent(ctx.user, eventId, {
          type: EVENT_TYPE.ACTIVITY,
          ...changes,
          ...(rpe !== undefined && { rpe: rpe / 10 }),
        });
        return {
          activity: {
            eventId,
            name: updated.name,
            sport: updated.sport!,
            rpe: rpeOutOfTen(updated.rpe),
            description: updated.description ?? null,
            equipmentId: updated.equipmentId ?? null,
          },
        };
      }),
  );

  registerTool(
    server,
    'set_activity_equipment',
    {
      title: 'Set the gear of activities',
      description:
        'Assigns your shoes or bike from list_equipment to your own recorded activities, replacing the primary gear it carried while any other attached pieces stay in place; a coach cannot change the gear of an athlete. Pass equipmentId null to detach the primary gear. Distances and totals follow the reassigned activities. Retry only the failed ids.',
      inputSchema: {
        equipmentId: z
          .number()
          .int()
          .positive()
          .nullable()
          .describe('Id from list_equipment, or null to detach the gear'),
        eventIds: z
          .array(z.number().int().positive())
          .min(1)
          .max(50)
          .describe('Ids of recorded activities (get_activities), at most 50'),
      },
      outputSchema: setEquipmentOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ equipmentId, eventIds }) =>
      run(setEquipmentOutput, async () => {
        const ownId = ownAthleteId(ctx, 'set_activity_equipment');
        if (equipmentId !== null) {
          const equipment = await deps.prisma.equipment.findFirst({
            where: { equipmentId, athleteId: ownId },
            select: { equipmentId: true },
          });
          if (!equipment) {
            throw new ToolError(
              `Equipment ${equipmentId} not found among your gear: list_equipment lists it and its ids.`,
            );
          }
        }
        const ids = [...new Set(eventIds)];
        const own = new Set(
          (
            await deps.prisma.event.findMany({
              where: {
                eventId: { in: ids },
                type: 'ACTIVITY',
                athleteId: ownId,
              },
              select: { eventId: true },
            })
          ).map((event) => event.eventId),
        );
        const updated: number[] = [];
        const failed: { eventId: number; reason: string }[] = [];
        for (const eventId of ids) {
          if (!own.has(eventId)) {
            failed.push({
              eventId,
              reason: 'Not found, or not one of your own recorded activities',
            });
            continue;
          }
          try {
            await deps.events.updateEvent(ctx.user, eventId, {
              type: EVENT_TYPE.ACTIVITY,
              equipmentId,
            });
            updated.push(eventId);
          } catch (error) {
            failed.push({ eventId, reason: errorMessage(error) });
          }
        }
        return { equipmentId, updated, failed };
      }),
  );
};
