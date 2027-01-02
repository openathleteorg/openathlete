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

describe('ToolContext.athlete', () => {
  const context = (coached: number[], withheld: number[], own?: number) =>
    new ToolContext(
      {
        user: {
          userId: 1,
          athlete: own ? { athleteId: own } : null,
          coachAthletes: coached.map((athleteId) => ({ athleteId })),
        },
        withheldAthletes: withheld.map((athleteId) => ({
          athleteId,
          name: `Athlete ${athleteId}`,
        })),
      } as unknown as McpPrincipal,
      {
        athlete: {
          findUniqueOrThrow: async () => ({
            user: { firstName: 'Ath', lastName: 'Lete', timeZone: 'UTC' },
          }),
        },
      } as unknown as PrismaService,
    );

  it('takes the only athlete of a coach without a profile', async () => {
    await expect(context([2], []).athlete()).resolves.toMatchObject({
      athleteId: 2,
    });
  });

  // The agent could believe it reads the one who has not allowed it
  it('does not guess when another athlete is withheld', async () => {
    await expect(context([2], [3]).athlete()).rejects.toThrow(
      /several athletes/,
    );
  });

  it('says why an athlete is withheld, but not for a stranger', async () => {
    await expect(context([2], [3]).athlete(3)).rejects.toThrow(
      /^Athlete 3 has not allowed/,
    );
    await expect(context([2], [3]).athlete(4)).rejects.toThrow(
      /^No access to athlete 4/,
    );
  });

  it("defaults to the user's own athlete, whoever is withheld", async () => {
    await expect(context([], [3], 9).athlete()).resolves.toMatchObject({
      athleteId: 9,
    });
  });
});
