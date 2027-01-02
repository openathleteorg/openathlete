import { GarminPersonalAPI } from '@/api/garmin-personal/garmin-personal.api';
import { garminPersonalKeys } from '@/api/garmin-personal/garmin-personal.keys';
import { useGetMeQuery } from '@/api/user';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type {
  GarminPersonalIncidentReason,
  GarminPersonalIncidentStage,
} from '@openathlete/shared';

function stageLabel(stage: GarminPersonalIncidentStage) {
  switch (stage) {
    case 'download':
      return m.garmin_incident_download();
    case 'parse':
      return m.garmin_incident_parse();
    case 'store':
      return m.garmin_incident_store();
    case 'matching':
      return m.garmin_incident_matching();
    case 'processing':
      return m.garmin_incident_processing();
  }
}

function reasonLabel(reason: GarminPersonalIncidentReason) {
  switch (reason) {
    case 'access_denied':
      return m.garmin_incident_access_denied();
    case 'not_found':
      return m.garmin_incident_not_found();
    case 'rate_limited':
      return m.garmin_personal_rate_limited();
    case 'unavailable':
      return m.garmin_incident_unavailable();
    case 'invalid_response':
      return m.garmin_incident_invalid_response();
    case 'fit_invalid':
      return m.garmin_incident_fit_invalid();
    case 'fit_not_activity':
      return m.garmin_incident_fit_not_activity();
    case 'fit_multisport_unsupported':
      return m.garmin_incident_fit_multisport_unsupported();
    case 'fit_limit':
      return m.garmin_incident_fit_limit();
    case 'download_failed':
      return m.garmin_incident_download_failed();
    case 'parse_failed':
      return m.garmin_incident_parse_failed();
    case 'store_failed':
      return m.garmin_incident_store_failed();
    case 'matching_review':
      return m.garmin_incident_matching_review();
    case 'processing_pending':
      return m.garmin_incident_processing_pending();
  }
}

export function GarminPersonalIncidents({
  userId,
  running,
  canRetry,
  onRetry,
}: {
  userId: number;
  running: boolean;
  canRetry: boolean;
  onRetry: (id: number) => void;
}) {
  const [page, setPage] = useState(1);
  const cache = useQueryClient();
  const { data: user } = useGetMeQuery();
  const query = useQuery({
    queryKey: [...garminPersonalKeys.incidents(userId), page],
    queryFn: () => GarminPersonalAPI.incidents(page),
    refetchInterval: running ? 5000 : false,
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (!running)
      void cache.invalidateQueries({
        queryKey: garminPersonalKeys.incidents(userId),
      });
  }, [cache, running, userId]);
  if (query.isError)
    return (
      <p role="alert" className="text-sm">
        {m.garmin_incident_load_failed()}
      </p>
    );
  const result = query.data;
  if (!result || result.total === 0) return null;
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(getLocale(), {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(new Date(`${value}T00:00:00Z`));
  const formatTime = (value: string) =>
    new Intl.DateTimeFormat(getLocale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: user?.timeZone ?? undefined,
    }).format(new Date(value));
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer text-sm underline">
        {m.garmin_incident_title({ count: String(result.total) })}
      </summary>
      <ul className="space-y-2 text-sm">
        {result.incidents.map((incident) => (
          <li key={incident.id} className="rounded-md border p-3 space-y-1">
            <p className="font-medium break-words">
              {incident.name}{' '}
              <span className="text-muted-foreground font-normal">
                #{incident.externalId}
              </span>
            </p>
            <p>
              {stageLabel(incident.stage)} · {reasonLabel(incident.reason)}
            </p>
            <p className="text-muted-foreground">
              {m.garmin_incident_window({
                start: formatDate(incident.windowStart),
                end: formatDate(incident.windowEnd),
              })}
            </p>
            <p className="text-muted-foreground">
              {formatTime(incident.lastSeenAt)} ·{' '}
              {m.garmin_incident_occurrences({
                count: String(incident.occurrences),
              })}
            </p>
            <p>
              {incident.resolvedAt
                ? m.garmin_incident_resolved()
                : incident.quarantined
                  ? m.garmin_incident_quarantined()
                  : m.garmin_incident_unresolved()}
            </p>
            {incident.retryable && !incident.resolvedAt && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canRetry || query.isPlaceholderData}
                onClick={() => onRetry(incident.id)}
              >
                {m.garmin_incident_retry()}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {result.total > result.pageSize && (
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || query.isFetching}
            onClick={() => setPage((p) => p - 1)}
          >
            {m.year_review_previous()}
          </Button>
          <span className="text-sm">
            {m.garmin_incident_page({
              page: String(page),
              total: String(Math.ceil(result.total / result.pageSize)),
            })}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={
              page * result.pageSize >= result.total || query.isFetching
            }
            onClick={() => setPage((p) => p + 1)}
          >
            {m.year_review_next()}
          </Button>
        </div>
      )}
    </details>
  );
}
