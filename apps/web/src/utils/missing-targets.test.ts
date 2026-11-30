import { AxiosError, AxiosHeaders } from 'axios';
import { describe, expect, it } from 'vitest';

import {
  AthleteMissingTargets,
  METRIC_TYPE,
  MISSING_ATHLETE_TARGETS_ERROR,
  TRAINING_ZONE_TYPE,
} from '@openathlete/shared';

import { missingTargetLine, missingTargetsOf } from './missing-targets';

function apiError(status: number, data: unknown) {
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data,
  });
}

const anna: AthleteMissingTargets = {
  athleteId: 7,
  firstName: 'Anna',
  lastName: 'Smith',
  missing: [
    { kind: 'metric', metricType: METRIC_TYPE.FTP_CYCLING },
    { kind: 'zone', zoneType: TRAINING_ZONE_TYPE.HEARTRATE, name: 'Zone 4' },
  ],
};

const refusal = {
  statusCode: 422,
  code: MISSING_ATHLETE_TARGETS_ERROR,
  message: 'Anna Smith lacks FTP',
  athletes: [anna],
};

describe('missingTargetsOf', () => {
  it('returns the athletes of a missing-targets refusal', () => {
    expect(missingTargetsOf(apiError(422, refusal))).toEqual([anna]);
  });

  it('ignores other errors', () => {
    expect(missingTargetsOf(new Error('network'))).toBeNull();
    expect(missingTargetsOf(apiError(400, refusal))).toBeNull();
    expect(
      missingTargetsOf(apiError(422, { ...refusal, code: 'OTHER' })),
    ).toBeNull();
    expect(
      missingTargetsOf(apiError(422, { ...refusal, athletes: [] })),
    ).toBeNull();
  });
});

describe('missingTargetLine', () => {
  it('names the athlete and everything they lack', () => {
    expect(missingTargetLine(anna)).toBe(
      'Anna Smith: no FTP (Cycling); no zone named Zone 4 (Heart Rate)',
    );
  });

  it('reads a zone without type as any zone of that name', () => {
    expect(
      missingTargetLine({
        ...anna,
        missing: [{ kind: 'zone', zoneType: null, name: 'Tempo' }],
      }),
    ).toBe('Anna Smith: no zone named Tempo');
  });

  it('reads a zone without name as a deleted zone', () => {
    expect(
      missingTargetLine({
        ...anna,
        missing: [{ kind: 'zone', zoneType: null, name: null }],
      }),
    ).toBe('Anna Smith: a target refers to a deleted zone');
  });
});
