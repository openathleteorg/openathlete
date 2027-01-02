import { eventKeys } from '@/api/event/event.keys';
import { GarminPersonalAPI } from '@/api/garmin-personal/garmin-personal.api';
import {
  useGarminPersonalMetricsStatus,
  useGarminPersonalStatus,
} from '@/api/garmin-personal/garmin-personal.hooks';
import { garminPersonalKeys } from '@/api/garmin-personal/garmin-personal.keys';
import { useGetMeQuery } from '@/api/user';
import { MultiSportSelector } from '@/components/training-zone-editor/multi-sport-selector';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
  GarminPersonalStatus,
  garminPersonalMetricsSyncSchema,
  garminPersonalSyncSchema,
} from '@openathlete/shared';

import { GarminPersonalIncidents } from './garmin-personal-incidents';
import { SettingsPanel, SettingsSection } from './settings-section';

function statusLabel(status: GarminPersonalStatus['status']) {
  switch (status) {
    case 'disconnected':
      return m.garmin_personal_disconnected();
    case 'idle':
      return m.garmin_personal_idle();
    case 'queued':
      return m.garmin_personal_queued();
    case 'running':
      return m.garmin_personal_running();
    case 'completed':
      return m.garmin_personal_completed();
    case 'partial':
      return m.garmin_personal_partial();
    case 'key_required':
      return m.garmin_personal_key_required();
    default:
      return m.garmin_personal_failed();
  }
}

export function GarminPersonalSection({
  onConnected,
}: {
  onConnected?: () => void;
} = {}) {
  const { data: user } = useGetMeQuery();
  return user ? (
    <PersonalConnection
      key={user.userId}
      userId={user.userId}
      onConnected={onConnected}
    />
  ) : null;
}

function PersonalConnection({
  userId,
  onConnected,
}: {
  userId: number;
  onConnected?: () => void;
}) {
  const cache = useQueryClient();
  const key = garminPersonalKeys.status(userId);
  const [apiKey, setApiKey] = useState('');
  const [activities, setActivities] = useState(false);
  const [metrics, setMetrics] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [startDate, setStartDate] = useState(() =>
    new Date(Date.now() - 27 * 86400000).toISOString().slice(0, 10),
  );
  const [endDate, setEndDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const status = useGarminPersonalStatus(userId);
  const metricsKey = garminPersonalKeys.metricsStatus(userId);
  const metricsStatus = useGarminPersonalMetricsStatus(
    userId,
    status.data?.connected === true && status.data.preferences.metrics === true,
  );
  const syncMetrics = useMutation({
    mutationFn: GarminPersonalAPI.syncMetrics,
    onSuccess: ({ queued }) => {
      if (!queued) toast.error(m.garmin_personal_metrics_already_running());
      void cache.invalidateQueries({ queryKey: metricsKey });
    },
    onError: () => toast.error(m.garmin_personal_metrics_failed()),
  });
  const healthRunning = ['queued', 'running'].includes(
    metricsStatus.data?.status ?? '',
  );
  const update = (value: GarminPersonalStatus) => {
    cache.setQueryData(key, value);
  };
  const failed = () => toast.error(m.garmin_personal_request_failed());
  const importFailed = () =>
    toast.error(m.garmin_personal_import_request_failed());
  const connect = useMutation({
    mutationFn: GarminPersonalAPI.connect,
    onSuccess: (value) => {
      setApiKey('');
      update(value);
      if (value.connected) onConnected?.();
    },
    onError: (error) => {
      setApiKey('');
      if (
        isAxiosError(error) &&
        error.response?.data?.message === 'key_required'
      )
        toast.error(m.garmin_personal_key_required());
      else failed();
    },
  });
  const preferences = useMutation({
    mutationFn: GarminPersonalAPI.preferences,
    // Sports are picked one after another: the next change must start from
    // the list the previous one sent
    onMutate: async (next) => {
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData<GarminPersonalStatus>(key, (current) =>
        current ? { ...current, preferences: next } : current,
      );
    },
    onSuccess: update,
    onError: () => {
      void cache.invalidateQueries({ queryKey: key });
      failed();
    },
  });
  const disconnect = useMutation({
    mutationFn: GarminPersonalAPI.disconnect,
    onSuccess: (value) => {
      setApiKey('');
      update(value);
    },
    onError: failed,
  });
  const refreshActivityStatus = () => {
    status.restartPolling();
    void cache.invalidateQueries({ queryKey: key });
  };
  const sync = useMutation({
    mutationFn: GarminPersonalAPI.sync,
    onSuccess: ({ queued }) => {
      if (!queued) toast.error(m.garmin_personal_activity_already_running());
      refreshActivityStatus();
    },
    onError: importFailed,
  });
  const retry = useMutation({
    mutationFn: GarminPersonalAPI.retryIncident,
    onSuccess: ({ queued }) => {
      if (!queued) toast.error(m.garmin_incident_retry_busy());
      refreshActivityStatus();
      void cache.invalidateQueries({
        queryKey: garminPersonalKeys.incidents(userId),
      });
    },
    onError: importFailed,
  });
  const value = status.data;
  useEffect(() => {
    if (value?.lastSyncedAt && (value.result?.imported ?? 0) > 0) {
      void cache.invalidateQueries({ queryKey: [eventKeys.getMyEvents] });
    }
  }, [cache, value?.lastSyncedAt, value?.result?.imported]);
  const busy =
    connect.isPending ||
    preferences.isPending ||
    disconnect.isPending ||
    sync.isPending ||
    retry.isPending ||
    syncMetrics.isPending;
  const running = value?.status === 'queued' || value?.status === 'running';
  const selected = value?.connected
    ? value.preferences
    : { activities, metrics, automatic };
  const setPreference = (
    name: 'activities' | 'metrics' | 'automatic',
    checked: boolean,
  ) => {
    if (value?.connected)
      preferences.mutate({ ...value.preferences, [name]: checked });
    else if (name === 'activities') setActivities(checked);
    else if (name === 'metrics') setMetrics(checked);
    else setAutomatic(checked);
  };
  const pull = async () => {
    const range = (
      selected.activities
        ? garminPersonalSyncSchema
        : garminPersonalMetricsSyncSchema
    ).safeParse({ startDate, endDate });
    if (!range.success) {
      toast.error(m.garmin_personal_date_invalid());
      return;
    }
    if (selected.activities) {
      try {
        await sync.mutateAsync(range.data);
      } catch {
        /* Each mutation reports its own error; wellness can still proceed. */
      }
    }
    if (selected.metrics) {
      // Wellness reads at most 28 days: the last ones of a longer range
      const earliest = new Date(`${range.data.endDate}T00:00:00Z`);
      earliest.setUTCDate(earliest.getUTCDate() - 27);
      const from = earliest.toISOString().slice(0, 10);
      syncMetrics.mutate({
        ...range.data,
        startDate: range.data.startDate > from ? range.data.startDate : from,
      });
    }
  };
  return (
    <SettingsSection
      title={m.garmin_personal_title()}
      description={m.garmin_personal_description()}
    >
      <SettingsPanel padded className="space-y-4 divide-y-0">
        <a
          className="text-sm underline"
          href="https://developer.garmin.com/gc-developer-program/personal/personal-api/"
          target="_blank"
          rel="noreferrer"
        >
          {m.garmin_personal_instructions()}
        </a>
        {status.isPending ? (
          <p>{m.garmin_personal_loading()}</p>
        ) : status.isError ? (
          <p role="alert">{m.garmin_personal_request_failed()}</p>
        ) : (
          <>
            {value?.connected && value.status !== 'key_required' && (
              <p>{m.garmin_personal_key_accepted()}</p>
            )}
            <p role="status">{statusLabel(value?.status ?? 'disconnected')}</p>
            <div className="flex items-center gap-2">
              <Checkbox
                id="garmin-personal-activities"
                disabled={busy || running || healthRunning}
                checked={selected.activities}
                onCheckedChange={(v) => setPreference('activities', v === true)}
              />
              <Label htmlFor="garmin-personal-activities">
                {m.garmin_personal_consent()}
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="garmin-personal-metrics"
                disabled={busy || running || healthRunning}
                checked={selected.metrics ?? false}
                onCheckedChange={(v) => setPreference('metrics', v === true)}
              />
              <Label htmlFor="garmin-personal-metrics">
                {m.garmin_personal_metrics_consent()}
              </Label>
            </div>
            <p className="text-sm text-muted-foreground">
              {m.garmin_personal_metrics_hint()}
            </p>
            <div className="flex items-center gap-2">
              <Checkbox
                id="garmin-personal-automatic"
                aria-describedby="garmin-personal-automatic-help"
                disabled={busy || running || healthRunning}
                checked={selected.automatic}
                onCheckedChange={(v) => setPreference('automatic', v === true)}
              />
              <Label htmlFor="garmin-personal-automatic">
                {m.garmin_personal_automatic()}
              </Label>
            </div>
            <p
              id="garmin-personal-automatic-help"
              className="text-sm text-muted-foreground"
            >
              {m.garmin_personal_automatic_help()}
            </p>
            {value?.connected && selected.activities && (
              <div className="space-y-2">
                <p className="text-sm font-medium">
                  {m.import_sport_filter_label()}
                </p>
                <MultiSportSelector
                  aria-label={m.import_sport_filter_label()}
                  value={value.preferences.excludedSports ?? []}
                  onChange={(excludedSports) =>
                    preferences.mutate({ ...value.preferences, excludedSports })
                  }
                  selectAll={false}
                  icons
                  placeholder={m.import_sport_filter_none()}
                  disabled={running || healthRunning}
                />
                <p className="text-sm text-muted-foreground">
                  {m.import_sport_filter_description({ provider: 'Garmin' })}
                </p>
              </div>
            )}
            {(running || healthRunning) && (
              <p className="text-sm text-muted-foreground">
                {m.garmin_personal_preferences_locked()}
              </p>
            )}
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                connect.mutate({ apiKey, ...selected });
              }}
            >
              <Label htmlFor="garmin-personal-key">
                {m.garmin_personal_key()}
              </Label>
              <Input
                id="garmin-personal-key"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                maxLength={4096}
                disabled={busy}
              />
              <Button
                type="submit"
                isLoading={connect.isPending}
                aria-label={m.garmin_personal_save()}
                aria-busy={connect.isPending}
                disabled={busy || apiKey.trim().length < 8}
              >
                {m.garmin_personal_save()}
              </Button>
            </form>
            {value?.connected && (
              <>
                <div className="flex flex-wrap gap-3">
                  <div>
                    <Label htmlFor="garmin-personal-start">
                      {m.garmin_personal_start()}
                    </Label>
                    <Input
                      id="garmin-personal-start"
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="garmin-personal-end">
                      {m.garmin_personal_end()}
                    </Label>
                    <Input
                      id="garmin-personal-end"
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">
                  {m.garmin_personal_range_hint()}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={pull}
                    disabled={
                      busy ||
                      running ||
                      healthRunning ||
                      (!selected.activities && !selected.metrics)
                    }
                  >
                    {m.garmin_personal_sync()}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => disconnect.mutate()}
                    disabled={busy}
                  >
                    {m.garmin_personal_disconnect()}
                  </Button>
                </div>
                {value.error && (
                  <p role="alert">
                    {value.error === 'rate_limited'
                      ? m.garmin_personal_rate_limited()
                      : value.status === 'key_required'
                        ? m.garmin_personal_key_required()
                        : m.garmin_personal_import_failed()}
                  </p>
                )}
                {value.result && (
                  <p>
                    {m.garmin_personal_result({
                      imported: String(value.result.imported),
                      existing: String(value.result.matched),
                      review: String(value.result.needsReview),
                      failed: String(value.result.failed),
                      pending: String(value.result.pending),
                    })}
                    {(value.result.skipped ?? 0) > 0
                      ? ` ${m.garmin_personal_skipped({ count: String(value.result.skipped) })}`
                      : ''}
                    {(value.result.filtered ?? 0) > 0
                      ? ` ${m.garmin_personal_filtered({ count: String(value.result.filtered) })}`
                      : ''}
                    {value.result.truncated
                      ? ` ${m.garmin_personal_truncated()}`
                      : ''}
                  </p>
                )}
                <GarminPersonalIncidents
                  userId={userId}
                  running={running}
                  canRetry={
                    selected.activities && !busy && !running && !healthRunning
                  }
                  onRetry={(id) => retry.mutate(id)}
                />
                {selected.metrics && (
                  <div className="space-y-2" aria-live="polite">
                    <p>{m.garmin_personal_metrics_title()}</p>
                    {metricsStatus.data?.recalculating && (
                      <p role="status">
                        {m.garmin_personal_metrics_recalculating()}
                      </p>
                    )}
                    {metricsStatus.isPending ? (
                      <p>{m.garmin_personal_loading()}</p>
                    ) : metricsStatus.isError ? (
                      <p role="alert">{m.garmin_personal_metrics_failed()}</p>
                    ) : (
                      metricsStatus.data && (
                        <>
                          <p role="status">
                            {m.garmin_personal_metrics_progress({
                              state: statusLabel(metricsStatus.data.status),
                              done: String(metricsStatus.data.completed),
                              total: String(metricsStatus.data.days),
                            })}
                          </p>
                          <p>
                            {m.garmin_personal_metrics_result({
                              imported: String(
                                metricsStatus.data.result.imported,
                              ),
                              updated: String(
                                metricsStatus.data.result.updated,
                              ),
                              preserved: String(
                                metricsStatus.data.result.preserved,
                              ),
                              missing: String(
                                metricsStatus.data.result.missing,
                              ),
                              failed: String(metricsStatus.data.failed),
                            })}
                          </p>
                          {metricsStatus.data.error === 'rate_limited' && (
                            <p>{m.garmin_personal_rate_limited()}</p>
                          )}
                          {metricsStatus.data.result.warnings.length > 0 && (
                            <p>{m.garmin_personal_metrics_warnings()}</p>
                          )}
                          {metricsStatus.data.tasks.length > 0 && (
                            <details>
                              <summary className="cursor-pointer text-sm underline">
                                {m.garmin_personal_metrics_tasks()}
                              </summary>
                              <ul className="space-y-1 text-sm">
                                {metricsStatus.data.tasks.map((task) => (
                                  <li key={task.date}>
                                    {new Intl.DateTimeFormat(getLocale(), {
                                      year: 'numeric',
                                      month: 'short',
                                      day: 'numeric',
                                      timeZone: 'UTC',
                                    }).format(
                                      new Date(`${task.date}T00:00:00Z`),
                                    )}
                                    : {statusLabel(task.status)}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </>
                      )
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </SettingsPanel>
    </SettingsSection>
  );
}
