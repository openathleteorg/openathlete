/**
 * The provider lists an activity that the watch is still recording. Saving it
 * would keep its totals so far for good: the next sync imports it once it ends.
 */
export class ActivityInProgressError extends Error {
  constructor(provider: string, externalId: string) {
    super(`${provider} activity ${externalId} is still being recorded`);
    this.name = 'ActivityInProgressError';
  }
}
