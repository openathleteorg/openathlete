import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { McpClientCategory } from '../auth/client-category';
import { McpPrincipal } from '../auth/mcp-auth.service';
import { ToolContext } from './context';

describe('ToolContext.healthFree', () => {
  const contextFor = (client: McpClientCategory) =>
    new ToolContext({ client } as McpPrincipal, {} as PrismaService);

  it('is on for ChatGPT only', () => {
    expect(contextFor('chatgpt').healthFree).toBe(true);
    for (const client of [
      'claude',
      'cursor',
      'mistral',
      'gemini',
      'other',
    ] as const) {
      expect(contextFor(client).healthFree).toBe(false);
    }
  });
});
