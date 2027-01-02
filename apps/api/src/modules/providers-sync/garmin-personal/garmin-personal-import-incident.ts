import { BadRequestException } from '@nestjs/common';

import type {
  GarminPersonalIncidentReason,
  GarminPersonalIncidentStage,
} from '@openathlete/shared';

import { GarminPersonalError } from './garmin-personal-client';

// Increment when a FIT parser or validation change can recover rejected recordings.
export const PERSONAL_FIT_RULE_VERSION = 1;

export function canRetryIncident(incident: {
  resolvedAt: Date | null;
  stage: string;
  reason: string;
  quarantineVersion: number | null;
}) {
  return (
    !incident.resolvedAt &&
    // The same rules would reject the same file again
    incident.quarantineVersion !== PERSONAL_FIT_RULE_VERSION &&
    ['download', 'parse', 'store', 'processing'].includes(incident.stage) &&
    ![
      'fit_not_activity',
      'fit_multisport_unsupported',
      'fit_limit',
      'matching_review',
    ].includes(incident.reason)
  );
}

export class PersonalActivityImportFailure extends Error {
  constructor(
    readonly stage: 'download' | 'parse',
    readonly original: unknown,
    readonly validationRejected = false,
  ) {
    super('Garmin Personal activity import failed');
  }
}

export function personalActivityIncident(error: unknown): {
  stage: GarminPersonalIncidentStage;
  reason: GarminPersonalIncidentReason;
  quarantineVersion?: number;
} | null {
  const stage =
    error instanceof PersonalActivityImportFailure ? error.stage : 'store';
  const original =
    error instanceof PersonalActivityImportFailure ? error.original : error;
  if (original instanceof GarminPersonalError) {
    if (original.code === 'key_required' || original.code === 'cancelled')
      return null;
    return { stage, reason: original.code };
  }
  if (
    stage === 'parse' &&
    original instanceof BadRequestException &&
    original.message === 'FIT_INVALID'
  )
    return {
      stage,
      reason: 'fit_invalid',
      ...(error instanceof PersonalActivityImportFailure &&
      error.validationRejected
        ? { quarantineVersion: PERSONAL_FIT_RULE_VERSION }
        : {}),
    };
  return {
    stage,
    reason:
      stage === 'download'
        ? 'download_failed'
        : stage === 'parse'
          ? 'parse_failed'
          : 'store_failed',
  };
}

export function personalActivityReceiptIncident(
  skipReason: string | null,
  needsReview: boolean,
): ReturnType<typeof personalActivityIncident> {
  switch (skipReason) {
    case 'FIT_NOT_ACTIVITY':
      return { stage: 'parse', reason: 'fit_not_activity' };
    case 'FIT_MULTISPORT_UNSUPPORTED':
      return { stage: 'parse', reason: 'fit_multisport_unsupported' };
    case 'FIT_LIMIT':
      return { stage: 'parse', reason: 'fit_limit' };
    default:
      return needsReview
        ? { stage: 'matching', reason: 'matching_review' }
        : null;
  }
}
