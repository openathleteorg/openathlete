import type { AxiosRequestConfig } from 'axios';

import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { type RoutingCredential } from '@openathlete/database';
import {
  type ApiEnvSchemaType,
  ROUTING_ERROR,
  ROUTING_USES,
  ROUTING_WAIT_SECONDS,
  type RoutingLimit,
  type RoutingQuota,
  type RoutingServiceStatusDto,
  type RoutingUse,
  routingQuotaSchema,
} from '@openathlete/shared';

import {
  AiCredentialCipher,
  apiKeyHint,
} from 'src/modules/ai/services/ai-credential-cipher';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  type RoutingCheck,
  RoutingServiceClient,
} from './routing-service.client';

const DISCONNECTED: RoutingServiceStatusDto = {
  state: 'disconnected',
  keyHint: null,
  quotas: [],
  checkedAt: null,
};

/** What is known after a check: an answer without numbers keeps the last ones. */
export function mergeQuotas(
  known: RoutingQuota[],
  checks: RoutingCheck[],
): RoutingQuota[] {
  return ROUTING_USES.map((use) => {
    const last = known.find((quota) => quota.use === use);
    const check = checks.find((item) => item.use === use);
    // A minute's limit may be what the headers of a 429 are about
    const said =
      check?.outcome === 'answered' || check?.outcome === 'exhausted'
        ? check
        : undefined;
    return {
      use,
      limit: said?.limit ?? last?.limit ?? null,
      remaining: said?.remaining ?? last?.remaining ?? null,
      resetsAt: said?.resetsAt ?? last?.resetsAt ?? null,
    };
  });
}

/** The full limit is back once its time has passed, without asking again. */
export function currentQuotas(quotas: RoutingQuota[], now: Date) {
  return quotas.map((quota) =>
    quota.resetsAt && new Date(quota.resetsAt) <= now
      ? { ...quota, remaining: quota.limit, resetsAt: null }
      : quota,
  );
}

/** What the service's answers are worth */
export interface RoutingAnswers {
  /** The answers there are, in the order asked */
  data: unknown[];
  /** The limit some of the requests met */
  limit: RoutingLimit | null;
}

/** The day's limit before the minute's: waiting does not help with it */
function limitOf(checks: RoutingCheck[]): RoutingLimit | null {
  if (checks.some(({ outcome }) => outcome === 'exhausted')) {
    return { per: 'day' };
  }
  const waits = checks.flatMap(({ outcome, retryAfter }) =>
    outcome === 'busy' ? [retryAfter ?? ROUTING_WAIT_SECONDS] : [],
  );
  return waits.length
    ? { per: 'minute', retryAfter: Math.max(...waits) }
    : null;
}

/** Each user's own openrouteservice key, and what is left on it. */
@Injectable()
export class RoutingServiceService {
  private readonly cipher: AiCredentialCipher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: RoutingServiceClient,
    config: ConfigService<ApiEnvSchemaType, true>,
  ) {
    this.cipher = new AiCredentialCipher(
      config.get('HASH_PEPPER'),
      'openathlete/routing-credentials',
    );
  }

  async status(userId: number): Promise<RoutingServiceStatusDto> {
    return this.present(await this.find(userId));
  }

  async save(userId: number, apiKey: string): Promise<RoutingServiceStatusDto> {
    const checks = await this.client.check(apiKey);
    this.assertAnswered(checks);
    if (this.isRejected(checks)) {
      throw new BadRequestException(ROUTING_ERROR.keyRejected);
    }
    const data = {
      encryptedApiKey: this.cipher.encrypt(apiKey),
      apiKeyHint: apiKeyHint(apiKey),
      quotas: mergeQuotas([], checks),
      checkedAt: new Date(),
      rejectedAt: null,
    };
    return this.present(
      await this.prisma.routingCredential.upsert({
        where: { userId },
        create: { ...data, userId },
        update: data,
      }),
    );
  }

  /** Asks the service again what is left. */
  async refresh(userId: number): Promise<RoutingServiceStatusDto> {
    const credential = await this.find(userId);
    if (!credential) return DISCONNECTED;
    const checks = await this.client.check(
      this.cipher.decrypt(credential.encryptedApiKey),
    );
    this.assertAnswered(checks);
    // The key may have been replaced or removed while the service answered
    await this.prisma.routingCredential.updateMany({
      where: { userId, encryptedApiKey: credential.encryptedApiKey },
      data: this.isRejected(checks)
        ? { rejectedAt: new Date() }
        : {
            quotas: mergeQuotas(this.quotasOf(credential), checks),
            checkedAt: new Date(),
            rejectedAt: null,
          },
    });
    return this.status(userId);
  }

  async remove(userId: number): Promise<RoutingServiceStatusDto> {
    await this.prisma.routingCredential.deleteMany({ where: { userId } });
    return DISCONNECTED;
  }

  /** The key everything that plans a route runs on; refuses without one. */
  async requireKey(userId: number): Promise<string> {
    const credential = await this.find(userId);
    if (!credential || credential.rejectedAt) {
      throw new ForbiddenException(ROUTING_ERROR.keyRequired);
    }
    return this.cipher.decrypt(credential.encryptedApiKey);
  }

  /**
   * Asks the service on the user's key, and keeps what the answers say is
   * left. The parts of one job go out together; some of them may fail, unless
   * `every` one is needed.
   */
  async ask(
    userId: number,
    use: RoutingUse,
    requests: AxiosRequestConfig[],
    { every = false } = {},
  ): Promise<RoutingAnswers> {
    const apiKey = await this.requireKey(userId);
    const answers = await Promise.all(
      requests.map((request) => this.client.request(use, request, apiKey)),
    );
    const checks = answers.map(({ check }) => check);
    await this.remember(userId, apiKey, checks);

    const answered = answers.filter(
      ({ check }) => check.outcome === 'answered',
    );
    const limit = limitOf(checks);
    if (every ? answered.length === answers.length : answered.length) {
      return { data: answered.map(({ data }) => data), limit };
    }
    const said = (outcome: RoutingCheck['outcome']) =>
      checks.some((check) => check.outcome === outcome);
    if (said('rejected')) {
      throw new ForbiddenException(ROUTING_ERROR.keyRequired);
    }
    if (limit?.per === 'day') {
      throw new HttpException(
        ROUTING_ERROR.exhausted,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (limit) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: ROUTING_ERROR.busy,
          retryAfter: limit.retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (said('refused')) {
      throw new UnprocessableEntityException(ROUTING_ERROR.noWay);
    }
    throw new ServiceUnavailableException(ROUTING_ERROR.unavailable);
  }

  /** `checkedAt` stays: it is about all limits, this about one of them. */
  private async remember(
    userId: number,
    apiKey: string,
    checks: RoutingCheck[],
  ): Promise<void> {
    const credential = await this.find(userId);
    // Replaced or removed while the service answered
    if (
      !credential ||
      this.cipher.decrypt(credential.encryptedApiKey) !== apiKey
    ) {
      return;
    }
    const where = { userId, encryptedApiKey: credential.encryptedApiKey };
    if (checks.some(({ outcome }) => outcome === 'rejected')) {
      await this.prisma.routingCredential.updateMany({
        where,
        data: { rejectedAt: new Date() },
      });
      return;
    }
    // Sent together, answered in any order: the lowest number is the latest
    const [latest] = checks
      .filter(
        ({ outcome, remaining }) =>
          (outcome === 'answered' || outcome === 'exhausted') &&
          remaining !== null,
      )
      .sort((a, b) => a.remaining! - b.remaining!);
    if (!latest) return;
    await this.prisma.routingCredential.updateMany({
      where,
      data: { quotas: mergeQuotas(this.quotasOf(credential), [latest]) },
    });
  }

  private find(userId: number) {
    return this.prisma.routingCredential.findUnique({ where: { userId } });
  }

  /** Routes are what the key is for: their answer decides. */
  private directions(checks: RoutingCheck[]) {
    return checks.find((check) => check.use === 'directions')?.outcome;
  }

  private isRejected(checks: RoutingCheck[]) {
    return this.directions(checks) === 'rejected';
  }

  private assertAnswered(checks: RoutingCheck[]) {
    if (this.directions(checks) === 'unavailable') {
      throw new ServiceUnavailableException(ROUTING_ERROR.unavailable);
    }
  }

  private quotasOf(credential: RoutingCredential): RoutingQuota[] {
    const parsed = routingQuotaSchema.array().safeParse(credential.quotas);
    return parsed.success ? parsed.data : [];
  }

  private present(
    credential: RoutingCredential | null,
  ): RoutingServiceStatusDto {
    if (!credential) return DISCONNECTED;
    return {
      state: credential.rejectedAt ? 'key_rejected' : 'connected',
      keyHint: credential.apiKeyHint,
      quotas: currentQuotas(this.quotasOf(credential), new Date()),
      checkedAt: credential.checkedAt.toISOString(),
    };
  }
}
