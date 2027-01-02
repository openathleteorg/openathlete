import { randomBytes, randomUUID } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { DeviceAccessService } from './device-access.service';
import { McpAuthService } from './mcp-auth.service';
import { OAuthClientsService } from './oauth-clients.service';
import { OAuthService } from './oauth.service';
import { hashToken } from './tokens';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const DAY_MS = 24 * 3600 * 1000;

describe('Device access (PostgreSQL)', () => {
  let prisma: PrismaService;
  let devices: DeviceAccessService;
  let auth: McpAuthService;
  const athlete = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
    coachAthletes: [],
  } as unknown as AuthUser;
  const coach = { ...athlete, userId: COACH_USER_ID } as AuthUser;

  const phone = (name = 'iPhone') => ({ deviceId: randomUUID(), name });
  /** Whether a token sends Apple Health data */
  const works = async (token: string) =>
    Boolean(await auth.authenticate(token, 'HEALTH_IMPORT'));

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    devices = new DeviceAccessService(prisma);
    auth = new McpAuthService(prisma);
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
    // Starts without the phone of the fixtures; the coach keeps theirs
    await prisma.mcpGrant.deleteMany({
      where: { userId: DELETED_USER_ID, kind: 'DEVICE' },
    });
  });

  it('gives a device a token good for Apple Health data only', async () => {
    const { mcpGrantId, token, expiresAt } = await devices.create(
      athlete,
      phone('iPhone'),
    );
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(29.9 * DAY_MS);
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(30 * DAY_MS);

    const principal = await auth.authenticate(token, 'HEALTH_IMPORT');
    expect(principal).toMatchObject({
      user: { userId: DELETED_USER_ID },
      scopes: ['health:write'],
      grantId: mcpGrantId,
    });
    expect(await auth.authenticate(token, 'MCP')).toBeNull();
    expect(await auth.authenticate(token, 'ACTIVITY_IMPORT')).toBeNull();

    // Only its hash is stored
    const stored = await prisma.mcpToken.findMany({
      where: { grantId: mcpGrantId },
    });
    expect(stored.map(({ tokenHash }) => tokenHash)).toEqual([
      hashToken(token),
    ]);

    expect(await devices.list(athlete)).toMatchObject([
      { mcpGrantId, name: 'iPhone', expiresAt },
    ]);
  });

  it('refuses the tokens given to agents and import apps', async () => {
    const { token: personal } = await auth.createPersonalToken(athlete, {
      name: 'Script',
      scopes: ['read', 'write'],
      expiresInDays: null,
    });
    expect(await works(personal)).toBe(false);

    // Even with the scope: what counts is what the token was issued for
    const grant = await prisma.mcpGrant.findFirstOrThrow({
      where: { userId: DELETED_USER_ID, kind: 'OAUTH' },
    });
    await prisma.mcpGrant.update({
      where: { mcpGrantId: grant.mcpGrantId },
      data: { scopes: { push: 'health:write' } },
    });
    for (const resource of ['MCP', 'ACTIVITY_IMPORT'] as const) {
      const token = `oa_at_${randomBytes(32).toString('base64url')}`;
      await prisma.mcpToken.create({
        data: {
          tokenHash: hashToken(token),
          type: 'ACCESS',
          resource,
          grantId: grant.mcpGrantId,
          expiresAt: new Date(Date.now() + DAY_MS),
        },
      });
      expect(await works(token)).toBe(false);
    }
  });

  it('replaces the access when the same device asks again', async () => {
    const device = phone('iPhone');
    const first = await devices.create(athlete, device);
    const second = await devices.create(athlete, {
      ...device,
      name: 'New name',
    });
    expect(second.mcpGrantId).toBe(first.mcpGrantId);
    expect(await works(first.token)).toBe(false);
    expect(await works(second.token)).toBe(true);
    expect(await devices.list(athlete)).toMatchObject([{ name: 'New name' }]);
  });

  it('keeps one access when a device asks several times at once', async () => {
    const device = phone();
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => devices.create(athlete, device)),
    );
    expect(await devices.list(athlete)).toHaveLength(1);
    const working = await Promise.all(answers.map(({ token }) => works(token)));
    expect(working.filter(Boolean)).toHaveLength(1);
  });

  it('keeps the previous token until the new one is used', async () => {
    const first = await devices.create(athlete, phone());
    // The first answer never reached the phone, which asked again
    const lost = await devices.renew(athlete, first.mcpGrantId);
    expect(await works(first.token)).toBe(true);
    const second = await devices.renew(athlete, first.mcpGrantId);

    expect(await works(second.token)).toBe(true);
    expect(await works(first.token)).toBe(false);
    expect(await works(lost.token)).toBe(false);
    expect(await works(second.token)).toBe(true);
  });

  it('expires after 30 days, stays listed and can be renewed', async () => {
    const { mcpGrantId, token } = await devices.create(athlete, phone());
    const past = new Date(Date.now() - 1000);
    await prisma.mcpToken.updateMany({
      where: { grantId: mcpGrantId },
      data: { expiresAt: past },
    });
    await prisma.mcpGrant.update({
      where: { mcpGrantId },
      data: { expiresAt: past },
    });
    expect(await works(token)).toBe(false);

    // The nightly cleanup deletes the token, not the device
    await new OAuthService(prisma, new OAuthClientsService(prisma), {
      get: () => 'https://api.example',
    } as never).deleteExpired();
    expect(
      await prisma.mcpToken.count({ where: { grantId: mcpGrantId } }),
    ).toBe(0);
    expect(await devices.list(athlete)).toMatchObject([
      { mcpGrantId, expiresAt: past },
    ]);

    const renewed = await devices.renew(athlete, mcpGrantId);
    expect(await works(renewed.token)).toBe(true);
    const [{ expiresAt }] = await devices.list(athlete);
    expect(expiresAt).toEqual(renewed.expiresAt);
  });

  it('loses access at once when removed, and cannot be renewed', async () => {
    const { mcpGrantId, token } = await devices.create(athlete, phone());
    await devices.remove(athlete, mcpGrantId);
    expect(await works(token)).toBe(false);
    expect(await devices.list(athlete)).toEqual([]);
    await expect(devices.renew(athlete, mcpGrantId)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('allows 20 devices, and replacing one of them', async () => {
    const mine = Array.from({ length: 20 }, () => phone());
    for (const device of mine) await devices.create(athlete, device);
    await expect(devices.create(athlete, phone())).rejects.toThrow(
      'At most 20 devices',
    );
    expect(await devices.list(athlete)).toHaveLength(20);
    const again = await devices.create(athlete, mine[0]);
    expect(await works(again.token)).toBe(true);
    // Each user has their own
    await devices.create(coach, phone());
  });

  it("leaves other users' devices alone", async () => {
    const [theirs] = await devices.list(coach);
    await expect(devices.renew(athlete, theirs.mcpGrantId)).rejects.toThrow(
      NotFoundException,
    );
    await expect(devices.remove(athlete, theirs.mcpGrantId)).rejects.toThrow(
      NotFoundException,
    );
    // The same id on two accounts, as when two people share a phone
    const shared = phone();
    const a = await devices.create(athlete, shared);
    const b = await devices.create(coach, shared);
    expect(b.mcpGrantId).not.toBe(a.mcpGrantId);
    expect(await works(a.token)).toBe(true);
  });

  it('keeps devices and agents apart', async () => {
    const { mcpGrantId, token } = await devices.create(athlete, phone());
    const agents = await auth.list(athlete);
    expect(agents.map(({ kind }) => kind).sort()).toEqual([
      'OAUTH',
      'PERSONAL_TOKEN',
    ]);
    await expect(auth.revoke(athlete, mcpGrantId)).rejects.toThrow(
      NotFoundException,
    );
    for (const agent of agents) {
      await expect(devices.renew(athlete, agent.mcpGrantId)).rejects.toThrow(
        NotFoundException,
      );
      await expect(devices.remove(athlete, agent.mcpGrantId)).rejects.toThrow(
        NotFoundException,
      );
    }
    expect(await works(token)).toBe(true);
  });

  it("replaces a device's tokens only, never an agent's", async () => {
    const { mcpGrantId: grantId } = await prisma.mcpGrant.findFirstOrThrow({
      where: { userId: DELETED_USER_ID, kind: 'OAUTH' },
    });
    const tokens: string[] = [];
    for (let i = 0; i < 2; i++) {
      const token = `oa_at_${randomBytes(32).toString('base64url')}`;
      await prisma.mcpToken.create({
        data: {
          tokenHash: hashToken(token),
          type: 'ACCESS',
          resource: 'MCP',
          grantId,
          expiresAt: new Date(Date.now() + DAY_MS),
        },
      });
      tokens.push(token);
    }
    expect(await auth.authenticate(tokens[1])).not.toBeNull();
    expect(await auth.authenticate(tokens[0])).not.toBeNull();
  });
});
