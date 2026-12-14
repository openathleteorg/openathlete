import type { ToolsInput } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import {
  CollectedTool,
  toolResultText,
} from 'src/modules/mcp/server/tool-collector';

/**
 * The MCP tools the assistant reads with: one athlete's data. Tools across
 * athletes (overview, list), the coach's library and the athlete's messages
 * stay out, as do activity streams, too large for a few tool steps.
 */
export const COACH_ASSISTANT_TOOLS = [
  'get_athlete_context',
  'get_calendar',
  'get_session',
  'get_activity',
  'get_activities',
  'get_training_load',
  'get_training_volume',
  'get_metrics',
  'get_capacities',
  'get_records',
  'get_custom_metrics',
  'get_questionnaire_answers',
  'get_coach_notes',
] as const;

/** Past this, a tool result is cut: the step budget is in tokens too */
export const TOOL_RESULT_MAX_CHARS = 20_000;
/**
 * What all the tool results of one answer may hold. Each result is sent
 * back with every later step, and a step may call several tools at once:
 * without a total, one question could cost hundreds of thousands of tokens
 * or outgrow the model's context.
 */
export const TOOL_READ_BUDGET_CHARS = 60_000;

/**
 * Turns the collected MCP tools into the assistant's: only those listed
 * above and annotated read-only, each pinned to the athlete of the
 * conversation. The model never chooses an athlete: `athleteId` leaves the
 * schemas it sees and is set here on every call. `onRead` hears of the
 * tools that answered, for the sources the coach sees.
 */
export function coachAssistantTools(
  collected: CollectedTool[],
  athleteId: number,
  onRead: (name: string) => void,
): ToolsInput {
  const allowed = new Set<string>(COACH_ASSISTANT_TOOLS);
  const tools: ToolsInput = {};
  let budget = TOOL_READ_BUDGET_CHARS;
  for (const tool of collected) {
    if (!allowed.has(tool.name) || tool.annotations.readOnlyHint !== true) {
      continue;
    }
    const { athleteId: pinned, ...shape } = tool.inputSchema;
    tools[tool.name] = createTool({
      id: tool.name,
      description: tool.description,
      inputSchema: z.object(shape),
      execute: async (input) => {
        if (budget <= 0) {
          return 'Error: the reading budget of this answer is spent. Answer with what you have read, and say what you could not check.';
        }
        // Reserved before the read: a step's calls run at the same time
        const max = Math.min(TOOL_RESULT_MAX_CHARS, budget);
        budget -= max;
        const result = await tool.handler({
          ...(input as Record<string, unknown>),
          ...(pinned ? { athleteId } : {}),
        });
        const text = toolResultText(result);
        budget += max - Math.min(text.length, max);
        const cut =
          text.length > max
            ? `${text.slice(0, max)}\n[cut: ask for a shorter period]`
            : text;
        // An error result reads as one, so the model corrects its call
        if (result.isError) return `Error: ${cut}`;
        onRead(tool.name);
        return cut;
      },
    });
  }
  return tools;
}
