import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  InjectThrottlerStorage,
  ThrottlerException,
  type ThrottlerStorage,
} from '@nestjs/throttler';

import {
  ActivityUploadWebhookCredentialsDto,
  ActivityUploadWebhookStatusDto,
  ApiEnvSchemaType,
  MAX_ACTIVITY_FILE_BYTES,
  WebhookConnector,
} from '@openathlete/shared';

import {
  UPLOAD_TOKEN_FORMAT,
  UPLOAD_TOKEN_PREFIX,
  hashUploadToken,
} from '../../../common/security/activity-upload-token';
import { ACTIVITY_WEBHOOK_UPLOAD_PATH } from '../../../common/security/payload-limits';
import { WEBHOOK_CREDENTIAL_RATE } from '../../../common/security/rate-limits';
import { AiCredentialCipher } from '../../ai/services/ai-credential-cipher';
import { mcpUrls } from '../../mcp/mcp-urls';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';

@Injectable()
export class ActivityUploadWebhookService {
  private readonly logger = new Logger(ActivityUploadWebhookService.name);
  private readonly cipher: AiCredentialCipher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly queue: QueueService,
    @InjectThrottlerStorage() private readonly throttler: ThrottlerStorage,
  ) {
    this.cipher = new AiCredentialCipher(
      this.config.getOrThrow('HASH_PEPPER'),
      'openathlete/activity-upload-webhook',
    );
  }

  async status(
    userId: number,
    connector: WebhookConnector,
  ): Promise<ActivityUploadWebhookStatusDto> {
    const webhook = await this.prisma.activityUploadWebhook.findUnique({
      where: { userId_connector: { userId, connector } },
      select: { lastUploadAt: true },
    });
    return {
      enabled: !!webhook,
      lastUploadAt: webhook?.lastUploadAt?.toISOString() ?? null,
    };
  }

  async generate(
    userId: number,
    connector: WebhookConnector,
  ): Promise<ActivityUploadWebhookCredentialsDto> {
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId },
      select: { athleteId: true },
    });
    if (!athlete) throw new ForbiddenException();

    const token = UPLOAD_TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const passkey =
      connector === 'rungap' ? randomBytes(32).toString('base64url') : null;
    const credential = {
      tokenHash: hashUploadToken(token),
      encryptedPasskey: passkey ? this.cipher.encrypt(passkey) : null,
    };
    await this.prisma.activityUploadWebhook.upsert({
      where: { userId_connector: { userId, connector } },
      create: { userId, connector, ...credential },
      update: credential,
    });
    const endpoint = `${mcpUrls(this.config).issuer}${ACTIVITY_WEBHOOK_UPLOAD_PATH}`;
    return {
      url: passkey ? `${endpoint}/${token}` : endpoint,
      token,
      passkey,
    };
  }

  async revoke(userId: number, connector: WebhookConnector): Promise<void> {
    await this.prisma.activityUploadWebhook.deleteMany({
      where: { userId, connector },
    });
  }

  async receive(
    token: string | undefined,
    body: unknown,
    contentType: string | undefined,
    signature: string | undefined,
    tokenInPath = false,
  ): Promise<{ queued: true }> {
    if (!token || !UPLOAD_TOKEN_FORMAT.test(token))
      throw new UnauthorizedException();

    const tokenHash = hashUploadToken(token);
    const webhook = await this.prisma.activityUploadWebhook.findUnique({
      where: { tokenHash },
      select: { userId: true, encryptedPasskey: true },
    });
    if (!webhook || (tokenInPath && !webhook.encryptedPasskey))
      throw new UnauthorizedException();

    // RunGap signs without a timestamp. The importer identifies exact replays
    // by the athlete and file hash in the activity's externalId.
    if (webhook.encryptedPasskey) {
      if (
        !Buffer.isBuffer(body) ||
        !signature ||
        !/^[0-9a-f]{64}$/i.test(signature)
      )
        throw new UnauthorizedException();
      let passkey: string;
      try {
        passkey = this.cipher.decrypt(webhook.encryptedPasskey);
      } catch {
        throw new UnauthorizedException();
      }
      const expected = createHmac('sha256', passkey).update(body).digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'hex')))
        throw new UnauthorizedException();
    }

    const { limit, ttl } = WEBHOOK_CREDENTIAL_RATE;
    const { isBlocked } = await this.throttler.increment(
      `activity-upload:${tokenHash}`,
      ttl,
      limit,
      ttl,
      'activity-upload',
    );
    if (isBlocked) throw new ThrottlerException();

    if (!Buffer.isBuffer(body) || !body.length || !contentType)
      throw new BadRequestException('Expected a FIT upload');
    const mediaType = contentType.split(';', 1)[0].trim().toLowerCase();
    if (
      mediaType !== 'multipart/form-data' &&
      mediaType !== 'application/octet-stream'
    )
      throw new BadRequestException('Expected a FIT upload');
    const upload =
      mediaType === 'multipart/form-data'
        ? await readMultipartFit(body, contentType)
        : { file: body, name: 'FIT activity' };
    if (!upload.file.length)
      throw new BadRequestException('Expected a FIT file');
    if (upload.file.length > MAX_ACTIVITY_FILE_BYTES)
      throw new PayloadTooLargeException();

    try {
      await this.queue.addWebhookFitImportJob(
        webhook.userId,
        upload.file,
        upload.name,
      );
    } catch (error) {
      if (error instanceof ThrottlerException) throw error;
      throw new ServiceUnavailableException('Could not queue the FIT upload');
    }

    const lastUploadAt = new Date();
    try {
      await this.prisma.activityUploadWebhook.updateMany({
        where: {
          tokenHash,
          OR: [{ lastUploadAt: null }, { lastUploadAt: { lt: lastUploadAt } }],
        },
        data: { lastUploadAt },
      });
    } catch {
      // The upload is already queued. An error response could trigger a retry.
      this.logger.warn('Could not record the last webhook upload time');
    }
    return { queued: true };
  }
}

async function readMultipartFit(body: Buffer, contentType: string) {
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(body), {
      headers: { 'Content-Type': contentType },
    }).formData();
  } catch {
    throw new BadRequestException('Invalid multipart upload');
  }

  const files = Array.from(form.values()).filter(
    (part) => typeof part !== 'string',
  );
  const metadata =
    files.find(
      (part) =>
        part.type === 'application/json' ||
        part.name.toLowerCase().endsWith('.json'),
    ) ?? form.get('metadata');
  const fit = files.filter(
    (part) =>
      part !== metadata &&
      (part.name.toLowerCase().endsWith('.fit') ||
        part.type === 'application/octet-stream'),
  );
  if (fit.length !== 1) throw new BadRequestException('Expected one FIT file');
  const [file] = fit;
  if (file.size > MAX_ACTIVITY_FILE_BYTES) throw new PayloadTooLargeException();

  const filename = file.name.replace(/\.fit$/i, '').trim();
  const name = (
    (await readRunGapTitle(metadata)) ||
    filename ||
    'FIT activity'
  ).slice(0, 100);
  return { file: Buffer.from(await file.arrayBuffer()), name };
}

async function readRunGapTitle(
  part: FormDataEntryValue | null,
): Promise<string> {
  if (
    part === null ||
    (typeof part === 'string' ? part.length : part.size) > 64 * 1024
  )
    return '';
  try {
    const value: unknown = JSON.parse(
      typeof part === 'string' ? part : await part.text(),
    );
    if (
      value &&
      typeof value === 'object' &&
      'title' in value &&
      typeof value.title === 'string'
    )
      return value.title.trim();
  } catch {
    // The file can still import without a usable title.
  }
  return '';
}
