import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import {
  CreateDeviceAccessDto,
  DeviceAccess,
  DeviceAccessToken,
  HEALTH_SCOPES,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { TOKEN_PREFIX, generateToken, hashToken } from './tokens';

const TOKEN_TTL_MS = 30 * 24 * 3600 * 1000;
const MAX_DEVICES = 20;

/**
 * The devices of a user that send Apple Health data without a session: a
 * phone has to do it in the background, where signing in is not possible.
 * Each one has its own access, which a session gives and renews.
 */
@Injectable()
export class DeviceAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthUser): Promise<DeviceAccess[]> {
    const grants = await this.prisma.mcpGrant.findMany({
      where: { userId: user.userId, kind: 'DEVICE' },
      orderBy: { createdAt: 'desc' },
    });
    return grants.map((grant) => ({
      mcpGrantId: grant.mcpGrantId,
      name: grant.name,
      createdAt: grant.createdAt,
      lastUsedAt: grant.lastUsedAt,
      expiresAt: grant.expiresAt,
    }));
  }

  /** Lets a device in. The same id again replaces its name and its token */
  create(
    user: AuthUser,
    dto: CreateDeviceAccessDto,
  ): Promise<DeviceAccessToken> {
    const device = { userId: user.userId, deviceId: dto.deviceId };
    const access = {
      name: dto.name,
      scopes: [...HEALTH_SCOPES],
      expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
    };
    return this.prisma.$transaction(async (tx) => {
      // First, and as one statement (ON CONFLICT): the row it locks makes a
      // second request of the same device wait, then replace this one
      const { mcpGrantId } = await tx.mcpGrant.upsert({
        where: { userId_deviceId: device },
        create: { kind: 'DEVICE', ...device, ...access },
        update: access,
      });
      // Counted afterwards: replacing one of them is always possible
      const count = await tx.mcpGrant.count({
        where: { userId: user.userId, kind: 'DEVICE' },
      });
      if (count > MAX_DEVICES) {
        throw new BadRequestException(
          `At most ${MAX_DEVICES} devices: remove one first`,
        );
      }
      await tx.mcpToken.deleteMany({ where: { grantId: mcpGrantId } });
      return this.issueToken(tx, mcpGrantId, access.expiresAt);
    });
  }

  /**
   * A new token for a device, even once the last one expired. The previous
   * ones work until this one is used: its answer may not reach the phone.
   */
  renew(user: AuthUser, mcpGrantId: number): Promise<DeviceAccessToken> {
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.mcpGrant.updateMany({
        where: { mcpGrantId, userId: user.userId, kind: 'DEVICE' },
        data: { expiresAt },
      });
      if (!count) throw new NotFoundException('Device not found');
      return this.issueToken(tx, mcpGrantId, expiresAt);
    });
  }

  /** Removes a device with its tokens: it loses access at once */
  async remove(user: AuthUser, mcpGrantId: number): Promise<void> {
    const { count } = await this.prisma.mcpGrant.deleteMany({
      where: { mcpGrantId, userId: user.userId, kind: 'DEVICE' },
    });
    if (!count) throw new NotFoundException('Device not found');
  }

  private async issueToken(
    tx: Prisma.TransactionClient,
    mcpGrantId: number,
    expiresAt: Date,
  ): Promise<DeviceAccessToken> {
    const token = generateToken(TOKEN_PREFIX.access);
    await tx.mcpToken.create({
      data: {
        tokenHash: hashToken(token),
        type: 'ACCESS',
        resource: 'HEALTH_IMPORT',
        grantId: mcpGrantId,
        expiresAt,
      },
    });
    return { mcpGrantId, token, expiresAt };
  }
}
