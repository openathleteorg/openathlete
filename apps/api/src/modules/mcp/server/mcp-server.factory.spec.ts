import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { McpScope } from '@openathlete/shared';

import { McpClientCategory } from '../auth/client-category';
import { McpPrincipal } from '../auth/mcp-auth.service';
import { McpServerFactory } from './mcp-server.factory';

// ESM-only, and nothing here reads a FIT file
jest.mock('@garmin/fitsdk', () => ({}));

/** Listing the tools and prompts calls none of the services behind them */
const factory = new (
  McpServerFactory as unknown as {
    new (): McpServerFactory;
  }
)();

/** All an agent is told on this connection, before it calls any tool */
async function offered({
  client = 'claude',
  scopes = ['read', 'write'],
  coaches = true,
  withheld = false,
}: {
  client?: McpClientCategory;
  scopes?: McpScope[];
  coaches?: boolean;
  withheld?: boolean;
} = {}) {
  const server = factory.create({
    user: {
      userId: 1,
      athlete: { athleteId: 1 },
      coachAthletes: coaches ? [{ athleteId: 2 }] : [],
    },
    withheldAthletes: withheld ? [{ athleteId: 3, name: 'Ada' }] : [],
    scopes,
    client,
  } as unknown as McpPrincipal);
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const agent = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(serverSide), agent.connect(clientSide)]);

  const { tools } = await agent.listTools();
  const { prompts } = await agent.listPrompts();
  const promptTexts = await Promise.all(
    prompts.map(({ name }) =>
      agent.getPrompt({
        name,
        arguments: { goal: 'A marathon', situation: 'A cold' },
      }),
    ),
  );
  return {
    tools: tools.map((tool) => tool.name),
    prompts: prompts.map((prompt) => prompt.name),
    instructions: agent.getInstructions(),
    definitions: tools,
    promptTexts,
  };
}

const COACH_TOOLS = ['get_athletes_overview', 'copy_sessions_to_athletes'];

describe('What a connection offers', () => {
  it.each([
    { scopes: ['read'], coaches: false },
    { scopes: ['read'], coaches: true },
    { scopes: ['read', 'write'], coaches: false },
    { scopes: ['read', 'write'], coaches: true },
  ] satisfies { scopes: McpScope[]; coaches: boolean }[])(
    'names no tool it lacks: $scopes, coaches: $coaches',
    async (connection) => {
      const everyTool = (await offered()).tools;
      const own = await offered(connection);
      const missing = everyTool.filter((name) => !own.tools.includes(name));
      const named = (value: unknown) => {
        const words = new Set(JSON.stringify(value).match(/[a-z]+(_[a-z]+)+/g));
        return missing.filter((name) => words.has(name));
      };

      expect(named(own.instructions)).toEqual([]);
      expect(named(own.promptTexts)).toEqual([]);
      for (const tool of own.definitions) {
        expect({ tool: tool.name, named: named(tool) }).toEqual({
          tool: tool.name,
          named: [],
        });
      }
    },
  );

  it('keeps what only works on coached athletes for those who coach', async () => {
    const coach = await offered();
    const athlete = await offered({ coaches: false });

    expect(coach.tools).toEqual(expect.arrayContaining(COACH_TOOLS));
    expect(athlete.tools).toEqual(
      coach.tools.filter((name) => !COACH_TOOLS.includes(name)),
    );
    expect(coach.prompts).toContain('review_athletes');
    expect(athlete.prompts).toEqual(
      coach.prompts.filter((name) => name !== 'review_athletes'),
    );
  });

  it('keeps the coach tools when every athlete withholds their data', async () => {
    // They tell the coach why, and what to ask
    const coach = await offered({ coaches: false, withheld: true });
    expect(coach.tools).toEqual(expect.arrayContaining(COACH_TOOLS));
  });

  it('tells a read-only agent what to do with the changes it suggests', async () => {
    const { instructions } = await offered({ scopes: ['read'] });
    expect(instructions).toContain('This connection can only read');
    expect((await offered()).instructions).not.toContain('can only read');
  });

  // OpenAI reviewed its tools and texts: they must not follow the connection
  it.each([['read'], ['read', 'write']] satisfies McpScope[][])(
    'gives ChatGPT the same whoever connects (%s, %s)',
    async (...scopes) => {
      const connect = (coaches: boolean) =>
        offered({ client: 'chatgpt', scopes, coaches });
      const athlete = await connect(false);
      expect(athlete).toEqual(await connect(true));
      expect(athlete.tools).toContain('get_athletes_overview');
      expect(athlete.prompts).toContain('review_athletes');
      expect(athlete.instructions).toContain('plan_sessions');
    },
  );
});
