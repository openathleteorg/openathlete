import { z } from 'zod';

import { CollectedTool } from 'src/modules/mcp/server/tool-collector';

import {
  TOOL_READ_BUDGET_CHARS,
  TOOL_RESULT_MAX_CHARS,
  coachAssistantTools,
} from './coach-assistant.tools';

// Jest cannot load Mastra's ESM build: a tool is its options here
jest.mock('@mastra/core/tools', () => ({
  createTool: (options: unknown) => options,
}));

type TestTool = {
  description: string;
  inputSchema: z.AnyZodObject;
  execute: (input: Record<string, unknown>) => Promise<string>;
};

const READ_ONLY = { readOnlyHint: true };

function tool(
  name: string,
  inputSchema: z.ZodRawShape,
  text = '{}',
  overrides: Partial<CollectedTool> = {},
): CollectedTool {
  return {
    name,
    description: `${name} description`,
    inputSchema,
    annotations: READ_ONLY,
    handler: jest.fn().mockResolvedValue({
      content: [{ type: 'text', text }],
    }),
    ...overrides,
  };
}

const asTest = (value: unknown) => value as TestTool;

describe('coachAssistantTools', () => {
  it('offers only the listed read-only tools', () => {
    const tools = coachAssistantTools(
      [
        tool('get_athlete_context', { athleteId: z.number().optional() }),
        tool('get_athletes_overview', {}),
        tool('list_athletes', {}),
        tool('get_messages', { athleteId: z.number().optional() }),
        tool('get_activity_streams', { eventId: z.number() }),
        // A write tool that somehow got through stays out too
        tool('get_calendar', {}, '{}', {
          annotations: { readOnlyHint: false },
        }),
      ],
      7,
      jest.fn(),
    );
    expect(Object.keys(tools)).toEqual(['get_athlete_context']);
  });

  it('pins every call to the athlete of the conversation', async () => {
    const context = tool('get_athlete_context', {
      athleteId: z.number().optional(),
    });
    const calendar = tool('get_calendar', {
      athleteId: z.number().optional(),
      from: z.string(),
    });
    const tools = coachAssistantTools([context, calendar], 7, jest.fn());

    // The model never sees an athlete to choose
    expect(Object.keys(asTest(tools.get_calendar).inputSchema.shape)).toEqual([
      'from',
    ]);
    await asTest(tools.get_calendar).execute({
      from: '2026-12-01',
      athleteId: 99,
    });
    expect(calendar.handler).toHaveBeenCalledWith({
      from: '2026-12-01',
      athleteId: 7,
    });
    await asTest(tools.get_athlete_context).execute({});
    expect(context.handler).toHaveBeenCalledWith({ athleteId: 7 });
  });

  it('leaves tools without an athlete as they are', async () => {
    const session = tool('get_session', { eventId: z.number() });
    const tools = coachAssistantTools([session], 7, jest.fn());
    await asTest(tools.get_session).execute({ eventId: 12 });
    expect(session.handler).toHaveBeenCalledWith({ eventId: 12 });
  });

  it('reports only the reads that answered, and errors as errors', async () => {
    const calls: string[] = [];
    const session = tool('get_session', { eventId: z.number() }, 'Not found', {
      handler: jest.fn().mockResolvedValue({
        isError: true,
        content: [{ type: 'text', text: 'Event 12 not found' }],
      }),
    });
    const tools = coachAssistantTools([session], 7, (name) => calls.push(name));
    await expect(
      asTest(tools.get_session).execute({ eventId: 12 }),
    ).resolves.toBe('Error: Event 12 not found');
    // A failed read is no source of the answer
    expect(calls).toEqual([]);

    const context = tool('get_athlete_context', {});
    const read = coachAssistantTools([context], 7, (name) => calls.push(name));
    await asTest(read.get_athlete_context).execute({});
    expect(calls).toEqual(['get_athlete_context']);
  });

  it('cuts a result too long for the step budget', async () => {
    const long = 'x'.repeat(TOOL_RESULT_MAX_CHARS + 100);
    const tools = coachAssistantTools(
      [tool('get_activities', {}, long)],
      7,
      jest.fn(),
    );
    const text = await asTest(tools.get_activities).execute({});
    expect(text.length).toBeLessThan(TOOL_RESULT_MAX_CHARS + 100);
    expect(text).toMatch(/cut: ask for a shorter period/);
  });

  it('stops reading once the answer has read its budget', async () => {
    const page = 'x'.repeat(TOOL_RESULT_MAX_CHARS);
    const session = tool('get_session', { eventId: z.number() }, page);
    const calls: string[] = [];
    const tools = coachAssistantTools([session], 7, (name) => calls.push(name));
    const reads = Math.ceil(TOOL_READ_BUDGET_CHARS / TOOL_RESULT_MAX_CHARS);
    let total = 0;
    // Called in parallel, as a model may in one step
    const texts = await Promise.all(
      Array.from({ length: reads + 2 }, (_, eventId) =>
        asTest(tools.get_session).execute({ eventId }),
      ),
    );
    for (const text of texts) total += text.length;
    expect(total).toBeLessThan(TOOL_READ_BUDGET_CHARS + 500);
    expect(texts[texts.length - 1]).toMatch(/reading budget of this answer/);
    // The handler is not even called once the budget is spent
    expect(session.handler).toHaveBeenCalledTimes(reads);
  });
});
