import { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { followApplyJob } from './follow-apply-job';

const getApplyJob = vi.hoisted(() => vi.fn());
vi.mock('./training-plan.api', () => ({ TrainingPlanAPI: { getApplyJob } }));

const status = (state: string) => ({ jobId: 'a', state });
const notFound = () =>
  new AxiosError('gone', undefined, undefined, undefined, {
    status: 404,
  } as AxiosResponse);

describe('followApplyJob', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getApplyJob.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  const follow = async () => {
    const onProgress = vi.fn();
    const end = followApplyJob('a', onProgress);
    await vi.runAllTimersAsync();
    return { end: await end, onProgress };
  };

  it('reads the job until it ends, through a lost connection', async () => {
    getApplyJob
      .mockResolvedValueOnce(status('waiting'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(status('active'))
      .mockResolvedValueOnce(status('completed'));

    const { end, onProgress } = await follow();

    expect(end).toEqual(status('completed'));
    expect(onProgress).toHaveBeenCalledTimes(3);
  });

  it('stops at a job that failed', async () => {
    getApplyJob.mockResolvedValue(status('failed'));

    expect((await follow()).end).toEqual(status('failed'));
  });

  it('does not know the end of a job that is gone', async () => {
    getApplyJob.mockRejectedValue(notFound());

    expect((await follow()).end).toBeNull();
    expect(getApplyJob).toHaveBeenCalledTimes(1);
  });

  it('gives up on a server that no longer answers', async () => {
    getApplyJob.mockRejectedValue(new Error('offline'));

    expect((await follow()).end).toBeNull();
  });
});
