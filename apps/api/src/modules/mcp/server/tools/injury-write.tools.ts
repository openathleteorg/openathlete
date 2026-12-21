import { z } from 'zod';

import { INJURY_STATUS } from '@openathlete/shared';

import { zonedClock } from 'src/common/utils/time-zone';
import { InjuryService } from 'src/modules/core/services/injury.service';

import { ToolError, athleteIdInput, run } from '../context';
import { injurySchema, toInjury } from '../injuries';
import { ToolRegistrar, WRITE, registerTool } from './deps';

const painInput = z
  .number()
  .int()
  .min(0)
  .max(10)
  .describe('Pain as the athlete says it: 0 (none) to 10 (severe)');

const statusInput = z
  .nativeEnum(INJURY_STATUS)
  .describe(
    'WORSENING (pain increased), IMPROVING (pain decreased), STABLE, or RESOLVED (pain gone)',
  );

const locationInput = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe('Body part, e.g. "Achilles left", "lower back"');

const contextInput = z
  .string()
  .max(2000)
  .describe(
    'What happened, what makes it worse, e.g. "sore since the long run"',
  );

/**
 * The injury log, written by hand. Independent of a period on the calendar:
 * `create_period` blocks training, these record what hurts and how much.
 * Registered only outside the health-free profile, which carries no injury.
 */
export const registerInjuryWriteTools: ToolRegistrar = (server, ctx, deps) => {
  const prisma = deps.prisma;
  // The service is stateless: the same prisma client and ability factory the
  // other tools get through deps
  const injuries = new InjuryService(prisma, deps.abilities);
  const injuryResult = injurySchema();

  /** An entry the user may change, with its athlete */
  const injuryOf = async (injuryId: number) => {
    const injury = await prisma.athleteInjury.findUnique({
      where: { athleteInjuryId: injuryId },
    });
    if (!injury || !ctx.athleteIds.includes(injury.athleteId)) {
      throw new ToolError(
        `Injury ${injuryId} not found: get_athlete_context lists the athlete's injuries with their ids.`,
      );
    }
    const scope = await ctx.athlete(injury.athleteId);
    return { injury, scope };
  };

  registerTool(
    server,
    'log_injury',
    {
      title: 'Record an injury',
      description:
        'Adds an entry to the athlete injury log: what hurts, how much (0-10), how it is going. Use it when the athlete reports an injury, and whenever they give a new pain score for a body part already logged: every call adds its own entry, so the log reads as a history of reports. This is not a period on the calendar: log_injury records the injury, create_period(kind: "injury") blocks training in the calendar, and a real injury usually wants both. A status progresses to RESOLVED with update_injury.',
      inputSchema: {
        athleteId: athleteIdInput,
        location: locationInput,
        pain: painInput,
        status: statusInput.optional().describe('Default: STABLE'),
        context: contextInput.optional(),
      },
      outputSchema: injuryResult,
      annotations: WRITE,
    },
    ({ athleteId, location, pain, status, context }) =>
      run(injuryResult, async () => {
        const scope = await ctx.athlete(athleteId);
        const injury = await injuries.createInjury(
          ctx.user,
          {
            location,
            painOutOf10: pain,
            status: status ?? INJURY_STATUS.STABLE,
            context: context ?? '',
          },
          scope.athleteId,
        );
        const day = (instant: Date) => zonedClock(instant, scope.timeZone).date;
        return toInjury(injury, day);
      }),
  );

  registerTool(
    server,
    'update_injury',
    {
      title: 'Change an injury',
      description:
        'Changes an entry of the injury log: a new pain score, a status moving to IMPROVING or RESOLVED, a corrected location or context. Only the fields given change. This is how an injury is closed once the pain is gone: update_injury with status RESOLVED, not delete_injury, which is for an entry made by mistake.',
      inputSchema: {
        injuryId: z
          .number()
          .int()
          .describe('injuryId from get_athlete_context'),
        location: locationInput.optional(),
        pain: painInput.optional(),
        status: statusInput.optional(),
        context: contextInput.optional(),
      },
      outputSchema: injuryResult,
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    },
    ({ injuryId, location, pain, status, context }) =>
      run(injuryResult, async () => {
        const { scope } = await injuryOf(injuryId);
        const injury = await injuries.updateInjury(ctx.user, injuryId, {
          ...(location !== undefined && { location }),
          ...(pain !== undefined && { painOutOf10: pain }),
          ...(status !== undefined && { status }),
          ...(context !== undefined && { context }),
        });
        const day = (instant: Date) => zonedClock(instant, scope.timeZone).date;
        return toInjury(injury, day);
      }),
  );

  registerTool(
    server,
    'delete_injury',
    {
      title: 'Delete an injury',
      description:
        'Removes an entry recorded by mistake from the injury log. An injury that is over is closed with update_injury (status RESOLVED) and stays in the log, so that the history of the pain score remains readable. A period on the calendar (kind injury) is a separate thing and stays: delete it with delete_period if it is no longer wanted.',
      inputSchema: {
        injuryId: z
          .number()
          .int()
          .describe('injuryId from get_athlete_context'),
      },
      outputSchema: z.object({ deleted: z.number() }),
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    },
    ({ injuryId }) =>
      run(z.object({ deleted: z.number() }), async () => {
        await injuryOf(injuryId);
        await injuries.deleteInjury(ctx.user, injuryId);
        return { deleted: 1 };
      }),
  );
};
