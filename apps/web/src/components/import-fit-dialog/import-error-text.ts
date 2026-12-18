import { m } from '@/paraglide/messages';
import { isAxiosError } from 'axios';

import type { ActivityFileKind } from './activity-file';

/** The message for a failed activity import, from the API's error code */
export function errorText(failure: unknown, kind: ActivityFileKind | null) {
  const status = isAxiosError(failure) ? failure.response?.status : undefined;
  const code = isAxiosError(failure)
    ? failure.response?.data?.message
    : undefined;
  if (
    status === 413 ||
    code === 'FIT_LIMIT' ||
    code === 'GPX_LIMIT' ||
    code === 'TCX_LIMIT'
  )
    return m.fit_import_limit();
  if (
    code === 'FIT_MULTISPORT_UNSUPPORTED' ||
    code === 'TCX_MULTISPORT_UNSUPPORTED'
  )
    return m.fit_import_multisport();
  if (
    code === 'FIT_DUPLICATE_TIME' ||
    code === 'GPX_DUPLICATE_TIME' ||
    code === 'TCX_DUPLICATE_TIME'
  )
    return m.fit_import_duplicate_time();
  if (code === 'GPX_NO_TIME') return m.gpx_import_no_time();
  if (code === 'TCX_NO_TIME') return m.tcx_import_no_time();
  if (status === 403) return m.fit_import_forbidden();
  if (status === 400)
    return kind === 'gpx'
      ? m.gpx_import_invalid()
      : kind === 'tcx'
        ? m.tcx_import_invalid()
        : m.fit_import_invalid();
  return m.fit_import_failed();
}
