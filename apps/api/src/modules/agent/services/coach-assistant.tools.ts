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
export const TOOL_RESULT_MAX_CHARS = 30_000;

/**
 * Turns the collected MCP tools into the assistant's: only those listed
 * above and annotated read-only, each pinned to the athlete of the
 * conversation. The model never chooses an athlete: `athleteId` leaves the
 * schemas it sees and is set here on every call.
 */
export function coachAssistantTools(
  collected: CollectedTool[],
  athleteId: number,
  onCall: (name: string) => void,
): ToolsInput {
  const allowed = new Set<string>(COACH_ASSISTANT_TOOLS);
  const tools: ToolsInput = {};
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
        onCall(tool.name);
        const result = await tool.handler({
          ...(input as Record<string, unknown>),
          ...(pinned ? { athleteId } : {}),
        });
        const text = toolResultText(result);
        const cut =
          text.length > TOOL_RESULT_MAX_CHARS
            ? `${text.slice(0, TOOL_RESULT_MAX_CHARS)}\n[cut: ask for a shorter period]`
            : text;
        // An error result reads as one, so the model corrects its call
        return result.isError ? `Error: ${cut}` : cut;
      },
    });
  }
  return tools;
}
