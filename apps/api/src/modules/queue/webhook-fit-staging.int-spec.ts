import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { randomInt, randomUUID } from 'node:crypto';

import { ThrottlerException } from '@nestjs/throttler';

import { QueueService, WebhookFitImportJobData } from './queue.service';

const redisUrl = process.env.INTEGRATION_REDIS_URL;

(redisUrl ? describe : describe.skip)('webhook FIT staging (Redis)', () => {
  const user = randomInt(1, 1_000_000_000);
  const other = user + 1;
  let redis: Redis;
  let queue: Queue<WebhookFitImportJobData>;
  let service: QueueService;
  const stage = (userId = user) =>
    service.addWebhookFitImportJob(userId, Buffer.from('fixture'), 'Run');

  beforeAll(async () => {
    redis = new Redis(redisUrl!);
    queue = new Queue(`fit-test-${randomUUID()}`, { connection: redis });
    // No worker consumes this queue, so the backlog stays deterministic.
    service = Object.assign(Object.create(QueueService.prototype), {
      webhookFitImportQueue: queue,
    });
    await queue.waitUntilReady();
  });

  afterAll(async () => {
    for (const job of await queue.getJobs(['waiting'])) {
      await service.deleteWebhookFitUpload(job.data.uploadId, job.data.userId);
    }
    await queue.obliterate();
    await queue.close();
    await redis.quit();
  });

  it('releases an unqueued upload and preserves one whose enqueue reply was lost', async () => {
    const userId = user + 2;
    const reservations = `openathlete:webhook-fit-staged:${userId}`;
    jest.spyOn(queue, 'add').mockRejectedValueOnce(new Error('not enqueued'));
    await expect(stage(userId)).rejects.toThrow('not enqueued');
    expect(await redis.exists(reservations)).toBe(0);
    jest.restoreAllMocks();

    const enqueue = queue.add.bind(queue);
    jest.spyOn(queue, 'add').mockImplementationOnce(async (...args) => {
      await enqueue(...args);
      throw new Error('lost reply');
    });
    try {
      await stage(userId);
      const [uploadId] = await redis.zrange(reservations, 0, -1);
      expect(await queue.getJob(uploadId)).toBeDefined();
      expect(await service.getWebhookFitUpload(uploadId)).toEqual({
        file: Buffer.from('fixture'),
        name: 'Run',
      });
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('enforces an atomic per-user cap, releases slots, and prunes expired reservations', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => stage()),
    );
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(3);
    for (const result of results)
      if (result.status === 'rejected')
        expect(result.reason).toBeInstanceOf(ThrottlerException);
    await stage(other);

    const jobs = await queue.getWaiting();
    const [first, second] = jobs.filter((job) => job.data.userId === user);
    const firstKey = `openathlete:webhook-fit-upload:${first.data.uploadId}`;
    expect(await redis.ttl(firstKey)).toBeGreaterThan(10790);
    expect(await redis.ttl(firstKey)).toBeLessThanOrEqual(10800);
    await service.deleteWebhookFitUpload(first.data.uploadId, user);
    expect(await redis.exists(firstKey)).toBe(0);
    await stage();

    // Model a file expiring while the user's other reservations are live.
    await redis.del(`openathlete:webhook-fit-upload:${second.data.uploadId}`);
    await redis.zadd(
      `openathlete:webhook-fit-staged:${user}`,
      0,
      second.data.uploadId,
    );
    await stage();
    await expect(stage()).rejects.toBeInstanceOf(ThrottlerException);
  });
});
