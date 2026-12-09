import { AxiosError, AxiosHeaders } from 'axios';
import { UnrecoverableError } from 'bullmq';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { StravaProviderService } from '../../providers-sync/providers/strava.provider.service';
import { StravaUploadProcessor } from '../../queue/processors/strava-upload.processor';
import { QueueService } from '../../queue/queue.service';
import {
  MAX_WORLD_FIT_BYTES,
  WorldStravaService,
} from './world-strava.service';

/** A FIT header, then nothing a parser would like: enough for the door */
const fit = (size = 64) => {
  const bytes = Buffer.alloc(size);
  bytes.write('.FIT', 8, 'latin1');
  return bytes;
};

const refusal = (status: number, data: unknown = {}) =>
  new AxiosError('refused', 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    data,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe('a World ride sent to Strava', () => {
  const findFirst = jest.fn();
  const addStravaUploadJob = jest.fn();
  const service = new WorldStravaService(
    { providerAccount: { findFirst } } as unknown as PrismaService,
    { addStravaUploadJob } as unknown as QueueService,
  );

  beforeEach(() => jest.resetAllMocks());

  it('queues the file once it knows the rider may write to Strava', async () => {
    findFirst.mockResolvedValue({
      providerAccountId: 7,
      scopes: 'read,activity:read_all,activity:write',
    });
    const file = fit();
    await expect(service.send(1, { buffer: file }, 'Morning')).resolves.toEqual(
      { queued: true },
    );
    const [job] = addStravaUploadJob.mock.calls[0];
    expect(job).toMatchObject({ providerAccountId: 7, name: 'Morning' });
    expect(Buffer.from(job.fit, 'base64').equals(file)).toBe(true);
    // The same file names the same job: sent once
    await service.send(1, { buffer: fit() }, 'Morning');
    expect(addStravaUploadJob.mock.calls[1][0].externalId).toBe(job.externalId);
  });

  it('asks to connect again without the right to write', async () => {
    for (const account of [null, { providerAccountId: 7, scopes: 'read' }]) {
      findFirst.mockResolvedValue(account);
      await expect(
        service.send(1, { buffer: fit() }, 'Ride'),
      ).rejects.toMatchObject({
        response: { code: 'STRAVA_WRITE_SCOPE_REQUIRED' },
      });
    }
    expect(addStravaUploadJob).not.toHaveBeenCalled();
  });

  it('turns down what is not a FIT file, or too large a one', async () => {
    await expect(
      service.send(1, { buffer: Buffer.from('<gpx></gpx>      ') }, 'Ride'),
    ).rejects.toThrow('FIT_INVALID');
    await expect(service.send(1, undefined, 'Ride')).rejects.toThrow(
      'FIT_INVALID',
    );
    await expect(
      service.send(1, { buffer: fit(MAX_WORLD_FIT_BYTES + 1) }, 'Ride'),
    ).rejects.toThrow('FIT_LIMIT');
    expect(findFirst).not.toHaveBeenCalled();
  });
});

describe('the upload job', () => {
  const findUnique = jest.fn();
  const uploadVirtualRide = jest.fn();
  const processor = new StravaUploadProcessor(
    { providerAccount: { findUnique } } as unknown as PrismaService,
    { uploadVirtualRide } as unknown as StravaProviderService,
  );
  const job = {
    providerAccountId: 7,
    name: 'Ride',
    externalId: 'openathlete-world-abc',
    fit: fit().toString('base64'),
  };
  const account = { status: 'active', scopes: 'read,activity:write' };

  beforeEach(() => jest.resetAllMocks());

  it('sends the file, and takes a ride Strava already has as done', async () => {
    findUnique.mockResolvedValue(account);
    uploadVirtualRide.mockResolvedValueOnce('sent');
    await expect(processor.upload(job)).resolves.toBe('sent');
    expect(uploadVirtualRide.mock.calls[0][1].bytes.equals(fit())).toBe(true);
    uploadVirtualRide.mockResolvedValueOnce('duplicate');
    await expect(processor.upload(job)).resolves.toBe('duplicate');
  });

  it('sends nothing once Strava is disconnected or may not be written', async () => {
    for (const gone of [
      null,
      { ...account, status: 'revoked' },
      { ...account, scopes: 'read' },
    ]) {
      findUnique.mockResolvedValue(gone);
      await expect(processor.upload(job)).resolves.toBe('disabled');
    }
    expect(uploadVirtualRide).not.toHaveBeenCalled();
  });

  it('does not retry what Strava refuses for good, retries the rest', async () => {
    findUnique.mockResolvedValue(account);
    uploadVirtualRide.mockRejectedValueOnce(refusal(403));
    await expect(processor.upload(job)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    uploadVirtualRide.mockRejectedValueOnce(refusal(503));
    await expect(processor.upload(job)).rejects.not.toBeInstanceOf(
      UnrecoverableError,
    );
  });
});
