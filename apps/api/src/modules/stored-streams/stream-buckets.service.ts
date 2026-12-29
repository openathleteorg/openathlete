import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { ApiEnvSchemaType } from '@openathlete/shared';

import { setStreamObjectReader } from '../core/helpers/stored-stream';
import { sha256Of } from '../core/helpers/stream-codec';

interface Bucket {
  name: string;
  client: S3Client;
}

/**
 * The private buckets holding the recordings of old activities: the main one
 * (STREAMS_S3_*) and its copy at another provider (STREAMS_COPY_S3_*). Both
 * optional: unconfigured, recordings stay in PostgreSQL.
 */
@Injectable()
export class StreamBucketsService implements OnModuleInit {
  private readonly logger = new Logger(StreamBucketsService.name);
  private buckets?: Bucket[];

  constructor(private readonly config: ConfigService<ApiEnvSchemaType, true>) {}

  onModuleInit() {
    if (this.isEnabled())
      setStreamObjectReader((key, sha256) => this.read(key, sha256));
  }

  isEnabled(): boolean {
    return !!this.config.get('STREAMS_S3_BUCKET');
  }

  /** The object from the first bucket that has it whole */
  async read(key: string, sha256: string): Promise<Uint8Array> {
    let failure: unknown;
    for (const bucket of this.all()) {
      try {
        const data = await this.get(bucket, key);
        if (sha256Of(data) === sha256) return data;
        failure = new Error('The object is damaged');
      } catch (error) {
        failure = error;
      }
      this.logger.warn(
        `Recording ${key} not read from ${bucket.name}: ${messageOf(failure)}`,
      );
    }
    throw failure;
  }

  /** Writes the object to every bucket, and reads it back from each */
  async write(key: string, data: Uint8Array, sha256: string): Promise<void> {
    await Promise.all(
      this.all().map(async (bucket) => {
        await bucket.client.send(
          new PutObjectCommand({ Bucket: bucket.name, Key: key, Body: data }),
        );
        if (sha256Of(await this.get(bucket, key)) !== sha256)
          throw new Error(`${bucket.name} did not keep ${key} as sent`);
      }),
    );
  }

  /** The buckets where the object is missing or damaged */
  async faults(key: string, sha256: string): Promise<string[]> {
    const faults = await Promise.all(
      this.all().map(async (bucket) => {
        try {
          return sha256Of(await this.get(bucket, key)) === sha256
            ? null
            : `${bucket.name}: ${key} is damaged`;
        } catch (error) {
          return `${bucket.name}: ${key}: ${messageOf(error)}`;
        }
      }),
    );
    return faults.filter((fault) => fault !== null);
  }

  /** Deletes up to 1000 objects from every bucket */
  async delete(keys: string[]): Promise<void> {
    await Promise.all(
      this.all().map(async ({ name, client }) => {
        const { Errors } = await client.send(
          new DeleteObjectsCommand({
            Bucket: name,
            Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
          }),
        );
        if (Errors?.length)
          throw new Error(
            `${name} refused to delete ${Errors.length} object(s): ${Errors[0].Code}`,
          );
      }),
    );
  }

  private async get({ name, client }: Bucket, key: string) {
    const { Body } = await client.send(
      new GetObjectCommand({ Bucket: name, Key: key }),
    );
    if (!Body) throw new Error('Empty answer');
    return Body.transformToByteArray();
  }

  private all(): Bucket[] {
    this.buckets ??= [
      this.bucket('STREAMS_S3'),
      ...(this.config.get('STREAMS_COPY_S3_BUCKET')
        ? [this.bucket('STREAMS_COPY_S3')]
        : []),
    ];
    return this.buckets;
  }

  private bucket(prefix: 'STREAMS_S3' | 'STREAMS_COPY_S3'): Bucket {
    return {
      name: this.config.get(`${prefix}_BUCKET`),
      client: new S3Client({
        endpoint: this.config.get(`${prefix}_ENDPOINT`),
        region: this.config.get(`${prefix}_REGION`),
        forcePathStyle: true,
        // One more try, then the other bucket: someone is waiting
        maxAttempts: 2,
        requestHandler: { connectionTimeout: 2_000, requestTimeout: 5_000 },
        credentials: {
          accessKeyId: this.config.get(`${prefix}_ACCESS_KEY_ID`),
          secretAccessKey: this.config.get(`${prefix}_SECRET_ACCESS_KEY`),
        },
      }),
    };
  }
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message || error.name : String(error);
