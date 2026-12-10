import { NotFoundException } from '@nestjs/common';

import { AccountDeletionService } from 'src/modules/auth/services/account-deletion.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { QueueService } from 'src/modules/queue/queue.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { DemoAthleteService } from './demo-athlete.service';

describe('DemoAthleteService.remove', () => {
  const deleteAccount = jest.fn<Promise<void>, [number]>();
  const findMany = jest.fn();
  const service = new DemoAthleteService(
    { user: { findMany } } as unknown as PrismaService,
    { deleteAccount } as unknown as AccountDeletionService,
    {} as QueueService,
    {} as FeatureAccessService,
  );

  beforeEach(() => {
    jest.useFakeTimers();
    deleteAccount.mockReset();
    findMany.mockResolvedValue([{ userId: 7 }]);
  });
  afterEach(() => jest.useRealTimers());

  it('tries again when the processing of its activities deadlocks', async () => {
    deleteAccount
      .mockRejectedValueOnce(new Error('code: "40P01", deadlock detected'))
      .mockResolvedValueOnce(undefined);
    const removed = service.remove(1);
    await jest.runAllTimersAsync();
    await removed;
    expect(deleteAccount).toHaveBeenCalledTimes(2);
  });

  it('gives up on any other error', async () => {
    deleteAccount.mockRejectedValue(new Error('storage is down'));
    await expect(service.remove(1)).rejects.toThrow('storage is down');
    expect(deleteAccount).toHaveBeenCalledTimes(1);
  });

  it('answers 404 without a demo athlete', async () => {
    findMany.mockResolvedValue([]);
    await expect(service.remove(1)).rejects.toBeInstanceOf(NotFoundException);
  });
});
