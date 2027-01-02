import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { ToolContext } from './context';
import { serverInstructions } from './prompts';
import { registerActivityWriteTools } from './tools/activity-write.tools';
import { registerAthleteWriteTools } from './tools/athlete-write.tools';
import { registerAthleteTools } from './tools/athlete.tools';
import { registerCalendarReadTools } from './tools/calendar-read.tools';
import { registerCalendarWriteTools } from './tools/calendar-write.tools';
import {
  registerCoachTools,
  registerCoachWriteTools,
} from './tools/coach.tools';
import type { ToolDeps } from './tools/deps';
import {
  registerEquipmentTools,
  registerEquipmentWriteTools,
} from './tools/equipment.tools';
import { registerExerciseTools } from './tools/exercise.tools';
import { registerInjuryWriteTools } from './tools/injury-write.tools';
import { registerLoadTools } from './tools/load.tools';
import { registerQuestionnaireTools } from './tools/questionnaire.tools';

async function listTools(healthFree = false) {
  const server = new McpServer({ name: 'test', version: '1' });
  const ctx = {
    healthFree,
    mentionsWriteTools: true,
    offersCoachTools: true,
  } as ToolContext;
  const deps = {} as ToolDeps;
  for (const register of [
    // The factory leaves recorded-activity changes and gear out of the
    // health-free profile, while the ChatGPT plugin is in OpenAI's review
    ...(healthFree
      ? []
      : [
          registerActivityWriteTools,
          registerEquipmentTools,
          registerEquipmentWriteTools,
        ]),
    registerAthleteTools,
    registerAthleteWriteTools,
    registerCalendarReadTools,
    registerCalendarWriteTools,
    registerExerciseTools,
    // The factory leaves the injury log out of the health-free profile
    ...(healthFree ? [] : [registerInjuryWriteTools]),
    registerLoadTools,
    registerCoachTools,
    registerCoachWriteTools,
    // The factory leaves questionnaires out of the health-free profile
    ...(healthFree ? [] : [registerQuestionnaireTools]),
  ]) {
    register(server, ctx, deps);
  }
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return (await client.listTools()).tools;
}

describe('MCP tool definitions', () => {
  it('say nothing of illness, injury or pain to a health-free client', async () => {
    for (const tool of await listTools(true)) {
      expect([tool.name, JSON.stringify(tool)]).not.toEqual([
        tool.name,
        expect.stringMatching(
          /illness|injur|symptom|pain|fever|HOOPER|BLOOD_PRESSURE|SPO2|PULSE_OX|SKIN_TEMP/i,
        ),
      ]);
    }
  });

  it('take no free-text metric notes from a health-free client', async () => {
    const tools = await listTools(true);
    const log = tools.find((tool) => tool.name === 'log_metrics');
    expect(JSON.stringify(log?.inputSchema)).not.toContain('"notes"');
  });

  it('point a health-free client at no tool it lacks', async () => {
    const tools = await listTools(true);
    expect(JSON.stringify(tools)).not.toMatch(
      /get_messages|get_questionnaire_answers|delete_activity|update_activity|set_activity_equipment|list_equipment|create_equipment|update_equipment|link_activity/,
    );
  });

  it('mark the tools that overwrite data as destructive', async () => {
    const tools = await listTools();
    const save = tools.find((tool) => tool.name === 'save_coach_note');
    expect(save?.annotations?.destructiveHint).toBe(true);
  });

  it('mark linking an activity as a change that may undo another link', async () => {
    const tools = await listTools();
    for (const name of ['link_activity', 'unlink_activity']) {
      const tool = tools.find((candidate) => candidate.name === name);
      expect({ name, annotations: tool?.annotations }).toEqual({
        name,
        annotations: expect.objectContaining({
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        }),
      });
    }
  });

  it('link only an activity the user confirmed', async () => {
    const tools = await listTools();
    const link = tools.find((tool) => tool.name === 'link_activity');
    expect(link?.description).toMatch(/wait for their yes/);
    const instructions = (healthFree: boolean) =>
      serverInstructions({
        healthFree,
        mentionsWriteTools: true,
        offersCoachTools: true,
      });
    expect(instructions(false)).toMatch(
      /link_activity once the user confirmed which activity it was/,
    );
    expect(instructions(true)).not.toMatch(/link_activity/);
  });

  it('keep illness and injury periods for other clients', async () => {
    const tools = await listTools();
    const create = tools.find((tool) => tool.name === 'create_period');
    expect(JSON.stringify(create?.inputSchema)).toMatch(/illness.*injury/);
  });

  it('give every tool a title, where clients look for it', async () => {
    const tools = await listTools();
    expect(tools.length).toBeGreaterThan(10);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.annotations?.title).toBe(tool.title);
    }
  });

  it('are self-contained: no $ref that a client could fail to resolve', async () => {
    const tools = await listTools();
    for (const tool of tools) {
      const schemas = JSON.stringify([tool.inputSchema, tool.outputSchema]);
      expect({ name: tool.name, hasRef: schemas.includes('"$ref"') }).toEqual({
        name: tool.name,
        hasRef: false,
      });
      expect(schemas).not.toContain('"anyOf":[]');
    }
  });

  // The description of a field wins over that of its schema
  it('tell the write tools how strength workouts go', async () => {
    const tools = await listTools();
    for (const name of ['plan_sessions', 'update_session']) {
      const tool = tools.find((candidate) => candidate.name === name);
      expect({ name, schema: JSON.stringify(tool?.inputSchema) }).toEqual({
        name,
        schema: expect.stringContaining('exercise and group items'),
      });
    }
  });

  it("point plan_sessions' workoutSteps at list_exercises", async () => {
    const tools = await listTools();
    const plan = tools.find((tool) => tool.name === 'plan_sessions');
    const sessions = (
      plan?.inputSchema.properties as {
        sessions: {
          items: { properties: { workoutSteps: { description?: string } } };
        };
      }
    ).sessions;
    expect(sessions.items.properties.workoutSteps.description).toContain(
      'list_exercises',
    );
  });

  // Found wherever a step appears: in the workout and in its repeat blocks
  const targetItems = (schema: unknown): object[] => {
    if (typeof schema !== 'object' || schema === null) return [];
    return Object.entries(schema).flatMap(([key, value]) =>
      key === 'targets'
        ? [(value as { items: object }).items]
        : targetItems(value),
    );
  };

  it.each(['plan_sessions', 'update_session'])(
    'show the targets of %s as one object, and as a union to ChatGPT',
    async (name) => {
      const targets = async (healthFree: boolean) => {
        const tools = await listTools(healthFree);
        const tool = tools.find((candidate) => candidate.name === name);
        return targetItems(tool?.inputSchema);
      };
      const flat = await targets(false);
      expect(flat).toHaveLength(2);
      for (const target of flat) {
        expect(target).toMatchObject({ type: 'object', required: ['type'] });
      }
      // Its tool list is reviewed: a change there needs a new review
      const reviewed = await targets(true);
      expect(reviewed).toHaveLength(2);
      for (const target of reviewed) {
        expect(target).toEqual({ anyOf: expect.any(Array) });
        expect((target as { anyOf: unknown[] }).anyOf).toHaveLength(8);
      }
    },
  );
});
