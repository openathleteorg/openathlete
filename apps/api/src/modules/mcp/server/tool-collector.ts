import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type {
  CallToolResult,
  ToolAnnotations,
} from '@modelcontextprotocol/sdk/types.js';
import type { z } from 'zod';

/** A tool as a registrar defines it, before any MCP server sees it */
export type CollectedTool = {
  name: string;
  description: string;
  inputSchema: z.ZodRawShape;
  annotations: ToolAnnotations;
  handler: (args: Record<string, unknown>) => Promise<CallToolResult>;
};

/**
 * Stands in for an McpServer and keeps what the registrars register, so an
 * agent the API runs itself calls the same tools as MCP clients, in process.
 * Registrars only call registerTool (see deps.ts).
 */
export function toolCollector(): { server: McpServer; tools: CollectedTool[] } {
  const tools: CollectedTool[] = [];
  const server = {
    registerTool(
      name: string,
      config: {
        description: string;
        inputSchema: z.ZodRawShape;
        annotations: ToolAnnotations;
      },
      handler: CollectedTool['handler'],
    ) {
      tools.push({
        name,
        description: config.description,
        inputSchema: config.inputSchema,
        annotations: config.annotations,
        handler,
      });
    },
  };
  return { server: server as unknown as McpServer, tools };
}

/** The text an MCP client would read from a tool's result */
export function toolResultText(result: CallToolResult): string {
  return result.content
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('\n');
}
