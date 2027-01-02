import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

import type { ApiEnvSchemaType } from '@openathlete/shared';

import {
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { CaslAbilityFactory } from 'src/modules/auth/services/casl-ability.factory';
import { EventService } from 'src/modules/core/services/event.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { ActivityFileService } from 'src/modules/stored-files/activity-file.service';
import type { StorageService } from 'src/modules/stored-files/storage.service';

import { McpAuthService } from '../auth/mcp-auth.service';
import { FILE_LINK_TTL_MS, signFileLink } from '../server/file-link';
import { McpFilesController } from './mcp-files.controller';

// ESM only, and not used here
jest.mock('@garmin/fitsdk', () => ({}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const SECRET = 'the-secret-of-the-instance';
/** The fixture's run, which has a file */
const EVENT = 3002;
const STRANGER_USER_ID = 1003;

describe('McpFilesController (PostgreSQL)', () => {
  let prisma: PrismaService;
  let auth: McpAuthService;
  let controller: McpFilesController;
  const get = jest.fn();

  const grant = async (data: object = {}, userId = DELETED_USER_ID) =>
    (
      await prisma.mcpGrant.create({
        data: {
          kind: 'PERSONAL_TOKEN',
          name: 'agent',
          scopes: ['read'],
          userId,
          ...data,
        },
      })
    ).mcpGrantId;
  const open = (grantId: number, signedAt = Date.now()) =>
    controller.download(
      signFileLink(SECRET, { eventId: EVENT, grantId }, signedAt).token,
    );

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const config = {
      get: (key: string) => (key === 'JWT_SECRET_KEY' ? SECRET : undefined),
    } as unknown as ConfigService<ApiEnvSchemaType, true>;
    const files = new ActivityFileService(
      prisma,
      { isEnabled: () => true, get } as unknown as StorageService,
      config,
    );
    const events = new EventService(
      prisma,
      new CaslAbilityFactory(),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      files,
    );
    auth = new McpAuthService(prisma);
    controller = new McpFilesController(auth, events, config);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    get.mockReset().mockImplementation(async () => Readable.from(['the FIT']));
  });

  it('gives the file, as often as asked while the link lasts', async () => {
    const grantId = await grant();
    for (let i = 0; i < 2; i++) {
      const file = await open(grantId);
      expect((await buffer(file.getStream())).toString()).toBe('the FIT');
      expect(file.getHeaders().disposition).toMatch(/-original\.fit"$/);
    }
  });

  it('stops with the access that asked for it', async () => {
    const grantId = await grant();
    await open(grantId);
    await auth.revoke({ userId: DELETED_USER_ID } as never, grantId);
    await expect(open(grantId)).rejects.toThrow(ForbiddenException);

    for (const data of [
      { expiresAt: new Date(Date.now() - 1000) },
      { scopes: ['write'] },
    ]) {
      await expect(open(await grant(data))).rejects.toThrow(ForbiddenException);
    }
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('stops when a replayed refresh token took the tokens of an OAuth access', async () => {
    await prisma.oAuthClient.create({
      data: { clientId: 'agent', name: 'Agent', redirectUris: [] },
    });
    const grantId = await grant({ kind: 'OAUTH', clientId: 'agent' });
    const token = (tokenHash: string, resource: 'MCP' | 'ACTIVITY_IMPORT') =>
      prisma.mcpToken.create({
        data: {
          tokenHash,
          resource,
          type: 'REFRESH',
          expiresAt: new Date(Date.now() + 60_000),
          grantId,
        },
      });
    await token('mcp', 'MCP');
    await open(grantId);

    // What OAuthService.refresh does: the grant stays, for a new sign-in
    await prisma.mcpToken.deleteMany({ where: { grantId } });
    await token('import', 'ACTIVITY_IMPORT');
    await expect(open(grantId)).rejects.toThrow(ForbiddenException);
  });

  it('refuses an expired or a forged link', async () => {
    const grantId = await grant();
    await expect(open(grantId, Date.now() - FILE_LINK_TTL_MS)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      controller.download(
        signFileLink('another secret', { eventId: EVENT, grantId }).token,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(get).not.toHaveBeenCalled();
  });

  it('checks again that the user may read the activity', async () => {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "user" (user_id, email, password, first_name, last_name, updated_at) VALUES (${STRANGER_USER_ID}, 'stranger@example.com', 'x', 'Str', 'Anger', now())`,
    );
    await expect(open(await grant({}, STRANGER_USER_ID))).rejects.toThrow(
      NotFoundException,
    );
    expect(get).not.toHaveBeenCalled();
  });
});
