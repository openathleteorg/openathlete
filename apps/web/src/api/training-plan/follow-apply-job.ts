import { isAxiosError } from 'axios';

import type { TrainingPlanApplyJobStatus } from '@openathlete/shared';

import { TrainingPlanAPI } from './training-plan.api';

const FIRST_DELAY_MS = 1000;
const LONGEST_DELAY_MS = 5000;
/** Unanswered reads in a row before giving up: about half a minute */
const MAX_ERRORS = 8;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads an apply job until it ends, less and less often. Null when its end
 * cannot be known: the job is gone, or the server stopped answering.
 */
export async function followApplyJob(
  jobId: string,
  onProgress: (status: TrainingPlanApplyJobStatus) => void,
): Promise<TrainingPlanApplyJobStatus | null> {
  let delay = FIRST_DELAY_MS;
  let errors = 0;
  for (;;) {
    await wait(delay);
    delay = Math.min(delay * 1.2, LONGEST_DELAY_MS);
    try {
      const status = await TrainingPlanAPI.getApplyJob(jobId);
      errors = 0;
      if (status.state === 'unknown') return null;
      onProgress(status);
      if (status.state === 'completed' || status.state === 'failed') {
        return status;
      }
    } catch (error) {
      const gone = isAxiosError(error) && error.response?.status === 404;
      if (gone || ++errors >= MAX_ERRORS) return null;
    }
  }
}
