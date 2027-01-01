import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import type { ToolContext } from './context';

/**
 * What every agent reads first (the initialize instructions). Without
 * health data, nothing on illness, injury or questionnaires. Names only the
 * tools the connection has: no write tool if it can only read, no athletes
 * overview for a user who coaches nobody.
 */
export const serverInstructions = ({
  healthFree,
  mentionsWriteTools,
  offersCoachTools,
}: Pick<
  ToolContext,
  'healthFree' | 'mentionsWriteTools' | 'offersCoachTools'
>) => {
  const reading = `get_calendar for the weeks concerned, get_training_load for load and form, get_training_volume and get_activities for history${healthFree ? '' : ', get_questionnaire_answers for what the athlete told their coach (fatigue, sleep, stress, how the week went)'}.`;
  const changes = mentionsWriteTools
    ? [
        `- Read before you write: ${reading}`,
        `- Plan whole blocks at once with plan_sessions (up to 60 sessions). Give key sessions a structured workout (workoutSteps) with targets from the athlete's zones, paces or percentages of VMA, FTP or HR max. Strength sets are in reps, seconds or meters, loads in kg; take their exerciseRef from list_exercises.`,
        ...(healthFree
          ? []
          : [
              `- Plans saved in the user's library (list_plans) go on the calendar whole with apply_plan, by start date or race day; shift_plan and remove_plan then act on the whole plan.`,
            ]),
        `- Every change shows in the athlete's calendar at once and reaches their watch: say what you are about to change before large edits, and prefer move_sessions and update_session over deleting and recreating.`,
        `- ${healthFree ? 'Travel or time off' : 'Illness, injury or travel'}: record it with create_period, then adapt the sessions it returns${healthFree ? '' : '. An injury is also an entry in the injury log: log_injury for the body part and the pain, update_injury to close it with status RESOLVED'}.`,
        `- Done sessions and recorded activities are the athlete's history${healthFree ? ': they cannot be changed here.' : '. Use update_activity to correct a recording and set_activity_equipment to change gear on several activities. delete_sessions removes the planned sessions, races and notes still to do; a recorded activity that is a duplicate or a broken recording goes through delete_activity, which previews it first and deletes it only with the confirm token it returns, once the user agreed. A session left missed although an activity was its outcome (another sport saved on the watch, another day, a race) is linked with link_activity once the user confirmed which activity it was; unlink_activity undoes a wrong link.'}`,
      ]
    : [
        `- Read before you answer: ${reading}`,
        "- list_plans shows the plans saved in the user's library.",
        '- This connection can only read: say what to change for the user to do it in OpenAthlete, or suggest reconnecting with write access.',
      ];

  const notes = `get_coach_notes holds what you noted about an athlete before${mentionsWriteTools ? ', save_coach_note what to remember' : ''}`;
  const messages = healthFree
    ? ''
    : '; get_messages reads your messages and session comments with an athlete';
  const sending = mentionsWriteTools
    ? ' send_message reaches a real person: send only a text the user approved.'
    : '';
  const people = offersCoachTools
    ? `- Coaches: get_athletes_overview shows who needs attention; ${notes}${messages}.${sending}`
    : `- Notes and messages: ${notes}; get_messages reads the user's messages and session comments with their coach.${sending}`;

  return `OpenAthlete holds an endurance athlete's training: planned sessions, activities synced from their devices, metrics, training zones and training load. Coaches reach the athletes they coach.

How to work:
- Call get_athlete_context first. It gives today's date in the athlete's time zone, zones (with the ids workout targets use), metrics, form, coming races and periods.
- Dates and times are local to the athlete: YYYY-MM-DD and HH:mm, never UTC.
${changes.join('\n')}
${people}
- Garmin-sourced activities and metric values carry source and attribution fields.

Units: distances in km, planned durations in minutes, workout steps in seconds or meters, paces as m:ss per km, effort (RPE) 1-10, load in TRIMP.`;
};

/** server.registerPrompt, typed by our schemas (see registerTool) */
function registerPrompt<Shape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  config: { title: string; description: string; argsSchema: Shape },
  handler: (args: z.output<z.ZodObject<Shape>>) => ReturnType<typeof text>,
) {
  (server.registerPrompt as (...args: unknown[]) => unknown).call(
    server,
    name,
    config,
    handler,
  );
}

const text = (value: string) => ({
  messages: [
    { role: 'user' as const, content: { type: 'text' as const, text: value } },
  ],
});

export function registerPrompts(
  server: McpServer,
  ctx: Pick<ToolContext, 'can' | 'healthFree' | 'offersCoachTools'>,
) {
  const canWrite = ctx.can('write');
  const { healthFree } = ctx;
  const apply = canWrite
    ? 'Show me the plan week by week and ask before saving it. Once I agree, save it with create_period and plan_sessions, then check the projected form with get_training_load.'
    : 'This connection can only read: present the plan so I can enter it, or ask me to reconnect with write access.';

  registerPrompt(
    server,
    'plan_training',
    {
      title: 'Build a training plan',
      description:
        'A periodized plan towards a goal, built from the athlete history, load and zones.',
      argsSchema: {
        goal: z
          .string()
          .describe('E.g. "marathon under 3h30", "first 100 km trail"'),
        raceDate: z.string().optional().describe('YYYY-MM-DD, if a race'),
        hoursPerWeek: z.string().optional().describe('Time available'),
        sessionsPerWeek: z.string().optional(),
        constraints: z
          .string()
          .optional()
          .describe(
            healthFree
              ? 'Days off, other sports, equipment...'
              : 'Days off, other sports, injuries, equipment...',
          ),
      },
    },
    ({ goal, raceDate, hoursPerWeek, sessionsPerWeek, constraints }) =>
      text(`Build my training plan in OpenAthlete.

Goal: ${goal}${raceDate ? `\nRace date: ${raceDate}` : ''}${hoursPerWeek ? `\nTime available per week: ${hoursPerWeek}` : ''}${sessionsPerWeek ? `\nSessions per week: ${sessionsPerWeek}` : ''}${constraints ? `\nConstraints: ${constraints}` : ''}

Method:
1. get_athlete_context, then get_training_volume and get_activities over the last 12 weeks, get_training_load, get_records for the main sport, and get_calendar for the weeks to plan (keep what is already there).
2. Start from the volume really done, not the time available. Raise the weekly load gradually, with a lighter week (-30 to -40%) every third or fourth week.
3. Periodize up to the goal: base, build, specific, then a taper of 1 to 3 weeks depending on the distance. Keep about 80% of the time easy.
4. Key sessions (intervals, tempo, long run or ride) get structured workouts with the athlete's zones or paces from their records and metrics. Easy sessions only need a duration and a zone.
5. Respect periods without training, and keep any A race the focus; B and C races replace a key session.
6. In the taper, cut the volume by 40 to 60% and keep the intensity.

${apply} Answer in my language.`),
  );

  // Built around illness and injury: no health-free version
  if (!healthFree)
    registerPrompt(
      server,
      'adapt_plan',
      {
        title: 'Adapt the plan',
        description:
          'Rework the coming sessions after an illness, injury, trip, fatigue or a missed week.',
        argsSchema: {
          situation: z
            .string()
            .describe(
              'E.g. "flu with fever since Monday", "knee pain on descents"',
            ),
          from: z.string().optional().describe('YYYY-MM-DD, default today'),
          until: z.string().optional().describe('YYYY-MM-DD, if known'),
        },
      },
      ({ situation, from, until }) =>
        text(`Adapt my training in OpenAthlete.

Situation: ${situation}${from ? `\nSince: ${from}` : ''}${until ? `\nUntil: ${until}` : ''}

Method:
1. get_athlete_context (injuries, races, periods), get_calendar for the next 3 weeks, get_training_load, the latest resting HR and HRV with get_metrics, and my recent questionnaire answers with get_questionnaire_answers.
2. Illness: symptoms above the neck allow easy sessions; fever, chest symptoms or aches mean rest until 24-48 h without them. Injury: no sessions that load the painful area, cross-train if pain allows, and suggest seeing a professional. Travel: short sessions or rest. Fatigue or a missed week: never squeeze the missed sessions into the next days.
3. ${
          canWrite
            ? 'Record the period with create_period (illness, injury or travel), and for an injury also log the entry with log_injury (body part, pain out of 10, status) so it shows in the injury log: the period blocks the sessions, the log keeps the injury itself. Then, for the sessions the period returns and those just after it, decide: rest, shorter and easier, or moved. Close the injury in the log with update_injury (status RESOLVED) once it is over.'
            : 'For the sessions in that time and those just after it, decide: rest, shorter and easier, or moved.'
        }
4. Come back progressively: about two easy days per day off, key sessions only once easy ones feel normal. Re-check the next A race: is the goal still realistic?

${
  canWrite
    ? 'Tell me what you will change and ask before applying it with move_sessions, update_session and delete_sessions; then show the new form with get_training_load.'
    : 'This connection can only read: tell me what to change.'
} Answer in my language.`),
    );

  registerPrompt(
    server,
    'review_week',
    {
      title: 'Review a week',
      description:
        'Compare what was planned and done, read the feedback, and suggest the next week.',
      argsSchema: {
        weekOf: z
          .string()
          .optional()
          .describe(
            'A day of the week to review, YYYY-MM-DD; default last week',
          ),
      },
    },
    ({ weekOf }) =>
      text(`Review my training week in OpenAthlete${weekOf ? ` (the week of ${weekOf})` : ' (last week, Monday to Sunday)'}.

1. get_athlete_context, then get_calendar for that week and the next one.
2. For each planned session: done, partly done or missed? For key sessions and races, read get_activity (laps, heart rate${healthFree ? '' : ', and my feedback answers'}).
3. get_training_load: weekly load against the recommended range, fatigue and form trend; get_metrics for resting HR, HRV and sleep if recorded${healthFree ? '' : '; get_questionnaire_answers for how I said I felt'}.
4. Tell me what went well, what to watch (${healthFree ? 'fatigue' : 'fatigue, pain mentioned in feedback'}, too much intensity), and what to change in the coming week.

${canWrite ? 'Suggest the changes and ask before applying them.' : ''} Answer in my language.`),
  );

  if (!ctx.offersCoachTools) return;
  registerPrompt(
    server,
    'review_athletes',
    {
      title: 'Review my athletes',
      description:
        'For coaches: who needs attention among the athletes you coach, and what to tell or change for each.',
      argsSchema: {
        focus: z
          .string()
          .optional()
          .describe('E.g. "only the marathon group", "those with a race soon"'),
      },
    },
    ({ focus }) =>
      text(`Review the athletes I coach in OpenAthlete${focus ? ` (${focus})` : ''}.

1. get_athletes_overview: start with those who have alerts, low compliance, ${healthFree ? '' : 'unread messages, '}a form far below zero or no recent activity.
2. For each of them: get_coach_notes for what I already know, get_calendar for last week and the next one, get_training_load${healthFree ? '' : ', get_messages for what they told me, and get_questionnaire_answers'}.
3. Tell me in a few lines per athlete what is going on and what to do: a session to change, a word to send, nothing.

${
  canWrite
    ? 'Draft the messages and the changes, and ask before applying them or sending anything (send_message, update_session, move_sessions). Save with save_coach_note what is worth remembering.'
    : 'This connection can only read: tell me what to change and what to write.'
} Answer in my language.`),
  );
}
