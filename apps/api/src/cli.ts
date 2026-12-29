import { Queue } from 'bullmq';
import Redis from 'ioredis';

import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { CliDeps, runCommand } from './cli/commands';
import { validateEnv } from './common/config/validate-env';
import { AccountDeletionService } from './modules/auth/services/account-deletion.service';
import { TokenService } from './modules/auth/services/token.service';
import {
  MIGRATION_QUEUE,
  type MigrationJobData,
} from './modules/migration/migration.service';
import { ResendContactsService } from './modules/notification/services/resend-contacts.service';
import { PrismaService } from './modules/prisma/services/prisma.service';
import { StreamBucketsService } from './modules/stored-streams/stream-buckets.service';
import { StreamMoverService } from './modules/stored-streams/stream-mover.service';
import { StripeService } from './modules/subscription/services/stripe.service';
import { SubscriptionService } from './modules/subscription/services/subscription.service';
import { SupportCampaignService } from './modules/subscription/services/support-campaign.service';
import { TransparencyService } from './modules/subscription/services/transparency.service';

/** Only what the commands need: no HTTP server, queues or listeners. */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      validationOptions: { allowUnknown: false, abortEarly: false },
    }),
  ],
  providers: [
    PrismaService,
    TokenService,
    StripeService,
    AccountDeletionService,
    ResendContactsService,
    SubscriptionService,
    TransparencyService,
    SupportCampaignService,
    StreamBucketsService,
    StreamMoverService,
  ],
})
class CliModule {}

async function main() {
  const app = await NestFactory.createApplicationContext(CliModule, {
    // Startup notices ("billing is disabled"...) would mix with the output
    logger: ['error'],
  });
  const config = app.get<ConfigService<ApiEnvSchemaType, true>>(ConfigService);
  const deps: CliDeps = {
    prisma: app.get(PrismaService),
    tokens: app.get(TokenService),
    accountDeletion: app.get(AccountDeletionService),
    resendContacts: app.get(ResendContactsService),
    streams: app.get(StreamMoverService),
    appUrl: config.get('APP_URL'),
    setStripeCustomerEmail: (customerId, email) =>
      app.get(StripeService).updateClubCustomer(customerId, { email }),
    campaignPreview: (userId) =>
      app.get(SupportCampaignService).preview(userId),
    queueFullImports: (ids) => queueFullImports(config.get('REDIS_URL'), ids),
    queueMigrationAnalyses: (ids, thenImport) =>
      queueMigrationAnalyses(config.get('REDIS_URL'), ids, thenImport),
    readInput,
    migrationCode: async (user) => {
      const stripe = app.get(StripeService);
      if (!stripe.billingEnabled) return null;
      const customer = await stripe.getOrCreateCustomer(
        user.userId,
        user.email,
      );
      return stripe.createMigrationCode(customer.id);
    },
  };
  try {
    process.exitCode = await runCommand(process.argv.slice(2), deps, (line) =>
      process.stdout.write(`${line}\n`),
    );
  } finally {
    await app.close();
  }
}

/** Same jobs as QueueService.addFullImportJob, run by the worker */
async function queueFullImports(
  redisUrl: string | undefined,
  providerAccountIds: number[],
) {
  const connection = redisUrl
    ? new Redis(redisUrl, { maxRetriesPerRequest: null })
    : new Redis({ maxRetriesPerRequest: null });
  const queue = new Queue('provider-full-import', {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 60_000,
      },
      removeOnComplete: {
        age: 7 * 24 * 3600,
      },
      removeOnFail: {
        age: 7 * 24 * 3600,
      },
    },
  });
  try {
    for (const providerAccountId of providerAccountIds) {
      const jobId = `full-import-${providerAccountId}`;
      const existing = await queue.getJob(jobId);
      if (existing) {
        const state = await existing.getState();
        if (state !== 'completed' && state !== 'failed') continue;
        await existing.remove();
      }
      await queue.add('full-import', { providerAccountId }, { jobId });
    }
  } finally {
    await queue.close();
    await connection.quit();
  }
}

/** Run by the worker's MigrationProcessor, one import at a time */
async function queueMigrationAnalyses(
  redisUrl: string | undefined,
  migrationImportIds: number[],
  thenImport: boolean,
) {
  const connection = redisUrl
    ? new Redis(redisUrl, { maxRetriesPerRequest: null })
    : new Redis({ maxRetriesPerRequest: null });
  const queue = new Queue<MigrationJobData>(MIGRATION_QUEUE, { connection });
  try {
    for (const migrationImportId of migrationImportIds) {
      await queue.add(
        'analyze',
        { kind: 'analyze', migrationImportId, thenImport, byMaintainer: true },
        {
          // Not the app's id, which stays taken by the first analysis
          jobId: `migration-rerun-${migrationImportId}-${Date.now()}`,
          attempts: 1,
          removeOnComplete: { age: 7 * 24 * 3600 },
          removeOnFail: { age: 30 * 24 * 3600 },
        },
      );
    }
  } finally {
    await queue.close();
    await connection.quit();
  }
}

async function readInput(): Promise<string> {
  // Nothing piped in: an interactive terminal would wait forever
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

void main();
