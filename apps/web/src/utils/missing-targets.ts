import { m } from '@/paraglide/messages';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { trainingZoneTypeLabelMap } from '@/utils/label-map/core/training-zone-type.label-map';
import { isAxiosError } from 'axios';

import {
  AthleteMissingTargets,
  MissingTarget,
  missingAthleteTargetsErrorSchema,
} from '@openathlete/shared';

/** The athletes an API refusal (422 MISSING_ATHLETE_TARGETS) lists, if any */
export function missingTargetsOf(
  error: unknown,
): AthleteMissingTargets[] | null {
  if (!isAxiosError(error) || error.response?.status !== 422) return null;
  const body = missingAthleteTargetsErrorSchema.safeParse(error.response.data);
  return body.success ? body.data.athletes : null;
}

function missingTargetText(target: MissingTarget): string {
  if (target.kind === 'metric') {
    return m.missing_targets_metric({
      metric: metricTypeLabelMap[target.metricType] ?? target.metricType,
    });
  }
  if (target.name === null) return m.missing_targets_deleted_zone();
  return target.zoneType
    ? m.missing_targets_zone_of_type({
        name: target.name,
        type: trainingZoneTypeLabelMap[target.zoneType],
      })
    : m.missing_targets_zone({ name: target.name });
}

/** "Anna Smith: no FTP (Cycling); no zone named Zone 4 (Heart Rate)" */
export function missingTargetLine(athlete: AthleteMissingTargets): string {
  return missingTargetsText(
    `${athlete.firstName} ${athlete.lastName}`,
    athlete.missing,
  );
}

export function missingTargetsText(
  athlete: string,
  missing: MissingTarget[],
): string {
  return m.missing_targets_athlete({
    athlete,
    missing: missing.map(missingTargetText).join('; '),
  });
}
