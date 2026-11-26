import { Queue, QueueEvents, Worker } from 'bullmq';
import { raw } from 'express';
import Redis from 'ioredis';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';

import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';

import { hashUploadToken } from '../../common/security/activity-upload-token';
import { AppThrottlerGuard } from '../../common/security/app-throttler.guard';
import { DEFAULT_RATE_LIMIT } from '../../common/security/rate-limits';
import { AiCredentialCipher } from '../ai/services/ai-credential-cipher';
import { ActivityUploadWebhookController } from '../core/controllers/activity-upload-webhook.controller';
import { ActivityUploadWebhookService } from '../core/services/activity-upload-webhook.service';
import { PrismaService } from '../prisma/services/prisma.service';
import { QueueService, WebhookFitImportJobData } from './queue.service';

const redisUrl = process.env.INTEGRATION_REDIS_URL;

(redisUrl ? describe : describe.skip)('webhook FIT staging (Redis)', () => {
  const user = randomInt(1, 1_000_000_000);
  const other = user + 1;
  const url = '/activity-import/webhook/upload';
  const file = Buffer.from('fixture');
  const pepper = 'integration-test-hash-pepper';
  const passkey = 'fixture-passkey';
  const generic = `oa_upload_${'a'.repeat(43)}`;
  const rungap = `oa_upload_${'b'.repeat(43)}`;
  const otherToken = `oa_upload_${'c'.repeat(43)}`;
  let app: INestApplication;
  let redis: Redis;
  let queue: Queue<WebhookFitImportJobData>;
  let service: QueueService;
  const stage = (userId = user) =>
    service.addWebhookFitImportJob(userId, file, 'Run');

  beforeAll(async () => {
    redis = new Redis(redisUrl!);
    queue = new Queue(`fit-test-${randomUUID()}`, { connection: redis });
    // No worker consumes this queue, so the backlog stays deterministic.
    service = Object.assign(Object.create(QueueService.prototype), {
      webhookFitImportQueue: queue,
    });
    await queue.waitUntilReady();

    const cipher = new AiCredentialCipher(
      pepper,
      'openathlete/activity-upload-webhook',
    );
    const credentials = new Map([
      [hashUploadToken(generic), { userId: user, encryptedPasskey: null }],
      [
        hashUploadToken(rungap),
        { userId: user, encryptedPasskey: cipher.encrypt(passkey) },
      ],
      [hashUploadToken(otherToken), { userId: other, encryptedPasskey: null }],
    ]);
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(DEFAULT_RATE_LIMIT)],
      controllers: [ActivityUploadWebhookController],
      providers: [
        { provide: APP_GUARD, useClass: AppThrottlerGuard },
        ActivityUploadWebhookService,
        {
          provide: ConfigService,
          useValue: new ConfigService({
            HASH_PEPPER: pepper,
            APP_URL: 'https://example.test',
          }),
        },
        { provide: QueueService, useValue: service },
        {
          provide: PrismaService,
          useValue: {
            activityUploadWebhook: {
              findUnique: ({ where }: { where: { tokenHash: string } }) =>
                credentials.get(where.tokenHash),
              updateMany: jest.fn(),
            },
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use(url, raw({ type: 'application/octet-stream' }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    for (const job of await queue.getJobs(['waiting', 'completed'])) {
      await service.deleteWebhookFitUpload(job.data.uploadId, job.data.userId);
    }
    await queue.obliterate();
    await queue.close();
    await redis.quit();
  });

  it('releases an unqueued upload and acknowledges a completed upload after a lost reply', async () => {
    const userId = user + 2;
    const reservations = `openathlete:webhook-fit-staged:${userId}`;
    jest.spyOn(queue, 'add').mockRejectedValueOnce(new Error('not enqueued'));
    await expect(stage(userId)).rejects.toThrow('not enqueued');
    expect(await redis.exists(reservations)).toBe(0);
    jest.restoreAllMocks();

    const workerConnection = redis.duplicate({ maxRetriesPerRequest: null });
    const worker = new Worker<WebhookFitImportJobData>(
      queue.name,
      async (job) =>
        service.deleteWebhookFitUpload(job.data.uploadId, job.data.userId),
      { connection: workerConnection, autorun: false },
    );
    const events = new QueueEvents(queue.name, {
      connection: workerConnection,
    });
    try {
      await events.waitUntilReady();
      const enqueue = queue.add.bind(queue);
      jest.spyOn(queue, 'add').mockImplementationOnce(async (...args) => {
        const job = await enqueue(...args);
        const finished = job.waitUntilFinished(events, 3000);
        void worker.run();
        await finished;
        throw new Error('lost reply');
      });
      await expect(stage(userId)).resolves.toBeUndefined();
      expect(await queue.getCompletedCount()).toBe(1);
      expect(await redis.exists(reservations)).toBe(0);
    } finally {
      jest.restoreAllMocks();
      await worker.close();
      await workerConnection.quit();
      await events.close();
    }
  });

  it('releases the staged file and slot after a lost staging reply', async () => {
    const userId = user + 3;
    const client = await queue.client;
    const runCommand = client.runCommand;
    let stagedKeys: [string, string] | undefined;
    client.runCommand = async (name, args) => {
      const result = await runCommand(name, args);
      if (name === 'stageWebhookFit') {
        stagedKeys = [args[0], args[1]];
        throw new Error('lost staging reply');
      }
      return result;
    };
    try {
      await expect(stage(userId)).rejects.toThrow('lost staging reply');
      expect(stagedKeys).toBeDefined();
      expect(await redis.exists(...stagedKeys!)).toBe(0);
    } finally {
      client.runCommand = runCommand;
    }
  });

  it('enforces one HTTP cap across both connectors and frees slots on cleanup and expiry', async () => {
    const send = (token: string) =>
      request(app.getHttpServer())
        .post(token === rungap ? `${url}/${token}` : url)
        .set('Content-Type', 'application/octet-stream')
        .set(
          token === rungap
            ? {
                'X-RunGap-HMAC-SHA256': createHmac('sha256', passkey)
                  .update(file)
                  .digest('hex'),
              }
            : { Authorization: `Bearer ${token}` },
        )
        .send(file);

    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        send(index % 2 ? generic : rungap),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([
      200, 200, 200, 429, 429, 429, 429, 429,
    ]);
    await send(otherToken).expect(200);

    const jobs = await queue.getWaiting();
    const [first, second] = jobs.filter((job) => job.data.userId === user);
    const firstKey = `openathlete:webhook-fit-upload:${first.data.uploadId}`;
    expect(await redis.ttl(firstKey)).toBeGreaterThan(10790);
    expect(await redis.ttl(firstKey)).toBeLessThanOrEqual(10800);
    await service.deleteWebhookFitUpload(first.data.uploadId, user);
    expect(await redis.exists(firstKey)).toBe(0);
    await send(rungap).expect(200);

    // Model a file expiring while the user's other reservations are live.
    await redis.del(`openathlete:webhook-fit-upload:${second.data.uploadId}`);
    await redis.zadd(
      `openathlete:webhook-fit-staged:${user}`,
      0,
      second.data.uploadId,
    );
    await send(generic).expect(200);
    await send(rungap).expect(429);
  });

  it('accepts a retried staging command even when its slot filled the cap', async () => {
    const userId = user + 4;
    await stage(userId);
    await stage(userId);
    const client = await queue.client;
    const runCommand = client.runCommand;
    client.runCommand = async (name, args) => {
      const result = await runCommand(name, args);
      if (name !== 'stageWebhookFit') return result;
      expect(result).toBe(1);
      return runCommand(name, args);
    };
    try {
      await expect(stage(userId)).resolves.toBeUndefined();
      expect(
        await redis.zcard(`openathlete:webhook-fit-staged:${userId}`),
      ).toBe(3);
    } finally {
      client.runCommand = runCommand;
    }
  });
});
