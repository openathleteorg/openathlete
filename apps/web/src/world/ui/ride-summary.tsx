import { useImportFitMutation } from '@/api/activity-import';
import { useSetRelatedActivityMutation } from '@/api/event';
import { useGetConnectedProvidersQuery } from '@/api/provider';
import { WorldAPI } from '@/api/world/world.api';
import { errorText } from '@/components/import-fit-dialog/import-error-text';
import { m } from '@/paraglide/messages';
import { activityPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { WorldEvent, trackWorld } from '../analytics';
import { WorldLogo } from '../brand/world-logo';
import type { RouteDefinition } from '../island/routes';
import { encodeRideFit } from '../record/fit';
import { rideBackups } from '../record/ride-backup';
import { summarize } from '../record/summary';
import { updateSettings, useSettings } from '../settings';
import type { WorldWorkout } from '../use-world-workout';
import { formatClock, formatKm } from './format';
import { Notice, Switch, WorldButton } from './kit';
import { AlertIcon, ArrowIcon, CheckIcon } from './kit/icons';
import { RideEarnings } from './progress/ride-earnings';
import type { RideOutcome } from './ride-screen';

/** Shorter rides are not worth an activity, and look like a false start */
const MIN_SAVE_SECONDS = 60;

type Saved = {
  activityId: number;
  link: 'linked' | 'already-done' | 'failed' | null;
  /** Sent on to Strava, when the rider asked: queued there, or refused */
  strava: 'queued' | 'failed' | null;
};

function Stat({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex flex-col-reverse rounded-[14px] p-3.5',
        highlight
          ? 'bg-[var(--w-mint)] text-[var(--w-night)]'
          : 'bg-[var(--w-surface)]',
      )}
    >
      <dt
        className={cn(
          'mt-1 text-[10.5px] font-semibold tracking-[0.12em] uppercase',
          highlight ? 'text-[rgb(5_12_52/0.7)]' : 'text-[var(--w-mute)]',
        )}
      >
        {label}
      </dt>
      <dd className="w-display text-[26px] leading-tight font-bold">{value}</dd>
    </div>
  );
}

/**
 * The end of a ride: what was done, then saved as a FIT activity through
 * the same import as an uploaded file, and linked to the session ridden.
 */
export function RideSummary({
  outcome,
  workout,
  routeName,
  routeKind,
  onShop,
  onDone,
}: {
  routeKind: RouteDefinition['kind'];
  /** Opens the shop, over the summary */
  onShop: () => void;
  outcome: RideOutcome;
  workout: WorldWorkout | null;
  routeName: string;
  /** Back to the hub, saved or discarded */
  onDone: () => void;
}) {
  const summary = useMemo(() => summarize(outcome.record), [outcome]);
  const [name, setName] = useState(
    () => workout?.name ?? m.world_default_activity_name(),
  );
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const importFit = useImportFitMutation();
  const link = useSetRelatedActivityMutation();
  const tooShort = summary.timerS < MIN_SAVE_SECONDS;
  // Strava, when it is connected: with the right to upload, the rider
  // chooses; connected before that right was asked, they are told how
  const { sendToStrava: toStrava } = useSettings();
  const strava = useGetConnectedProvidersQuery().data?.find(
    (account) => account.provider === 'STRAVA',
  );
  const mayUpload = !!strava?.activityDescriptionAuthorized;

  const save = async () => {
    setSaving(true);
    try {
      const bytes = await encodeRideFit(outcome.record, {
        productName: 'OpenAthlete World',
      });
      const stamp = new Date(outcome.record.startedAt)
        .toISOString()
        .slice(0, 16);
      const file = new File(
        [bytes as BlobPart],
        `openathlete-world-${stamp}.fit`,
        { type: 'application/octet-stream' },
      );
      const title =
        name.trim().slice(0, 100) || m.world_default_activity_name();
      const result = await importFit.mutateAsync({ file, name: title });
      // After the activity is saved: Strava's copy, when it comes back, is
      // then known as this ride and not saved a second time
      const sent =
        mayUpload && toStrava
          ? await WorldAPI.sendToStrava(file, title)
              .then(() => 'queued' as const)
              .catch(() => 'failed' as const)
          : null;
      let linked: Saved['link'] = null;
      if (workout) {
        if (workout.done) linked = 'already-done';
        else
          linked = await link
            .mutateAsync({
              eventId: workout.eventId,
              activityId: result.eventId,
            })
            .then(() => 'linked' as const)
            .catch(() => 'failed' as const);
      }
      setSaved({ activityId: result.eventId, link: linked, strava: sent });
      // Saved: nothing left to offer back, even if the rider leaves through
      // the activity's link rather than the hub
      void rideBackups.clear();
      trackWorld(WorldEvent.ride_saved, {
        route_kind: routeKind,
        with_session: workout !== null,
        session_link: linked,
        strava: sent ?? (strava ? 'off' : 'not_connected'),
        renamed:
          name.trim() !== (workout?.name ?? m.world_default_activity_name()),
      });
    } catch (error) {
      trackWorld(WorldEvent.ride_save_failed, {
        code: error instanceof Error ? error.name : 'unknown',
      });
      toast.error(errorText(error, 'fit'));
    } finally {
      setSaving(false);
    }
  };

  const dash = '–';
  const stats: { label: string; value: string; highlight?: boolean }[] = [
    { label: m.world_stat_duration(), value: formatClock(summary.timerS) },
    { label: m.world_stat_km(), value: formatKm(summary.distanceM, 1) },
    {
      label: m.world_stat_avg_watts(),
      value: summary.avgPowerW !== null ? `${summary.avgPowerW}` : dash,
    },
    {
      label: m.world_stat_np_watts(),
      value:
        summary.normalizedPowerW !== null
          ? `${summary.normalizedPowerW}`
          : dash,
    },
    { label: m.world_stat_kj(), value: `${Math.round(summary.workJ / 1000)}` },
    {
      label: m.world_stat_avg_bpm(),
      value:
        summary.avgHeartRateBpm !== null ? `${summary.avgHeartRateBpm}` : dash,
    },
    { label: m.world_stat_ascent_m(), value: `+${summary.ascentM}` },
    outcome.inTargetShare !== null
      ? {
          label: m.world_stat_in_target(),
          value: `${Math.round(outcome.inTargetShare * 100)} %`,
          highlight: true,
        }
      : {
          label: m.world_stat_avg_rpm(),
          value:
            summary.avgCadenceRpm !== null ? `${summary.avgCadenceRpm}` : dash,
        },
  ];

  return (
    <div className="absolute inset-0 z-20 grid place-items-center overflow-y-auto bg-[var(--w-night)] px-4 pt-[calc(var(--safe-top)+24px)] pb-[calc(var(--safe-bottom)+24px)] motion-safe:animate-[w-curtain-up_0.3s_ease-out]">
      <main className="w-full max-w-[44rem] rounded-[26px] bg-[var(--w-ink)] p-[clamp(20px,4vw,30px)]">
        <header className="flex items-center justify-between gap-4">
          <h1 className="w-label">{m.world_summary_title()}</h1>
          <WorldLogo variant="horizontal" className="w-[150px]" />
        </header>

        <label className="mt-4 block">
          <span className="sr-only">{m.world_summary_name()}</span>
          <input
            value={name}
            maxLength={100}
            disabled={!!saved}
            onChange={(event) => setName(event.target.value)}
            className="w-display w-full rounded-lg border-0 border-b-2 border-transparent bg-transparent px-0 text-[clamp(24px,4vw,34px)] font-bold text-[var(--w-text)] outline-none hover:border-[var(--w-line)] focus:border-[var(--w-sky)] disabled:hover:border-transparent"
          />
        </label>
        <p className="mt-1 text-sm text-[var(--w-mute)]">
          {[
            routeName,
            saved?.link === 'linked' && workout
              ? m.world_summary_linked({ name: workout.name })
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>

        <dl
          className="my-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
          data-world-summary
        >
          {stats.map((stat) => (
            <Stat key={stat.label} {...stat} />
          ))}
        </dl>

        <RideEarnings
          progress={outcome.progress}
          kind={routeKind}
          onShop={onShop}
        />

        {saved ? (
          <div className="grid gap-4">
            <Notice
              className="bg-[var(--w-surface)]"
              icon={<CheckIcon />}
              color="var(--w-mint)"
              title={m.world_summary_saved()}
              detail={
                [
                  saved.link === 'already-done'
                    ? m.world_summary_already_done()
                    : saved.link === 'failed'
                      ? m.world_summary_link_failed()
                      : null,
                  saved.strava === 'queued'
                    ? m.world_summary_strava_sent()
                    : saved.strava === 'failed'
                      ? m.world_summary_strava_failed()
                      : null,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
            />
            <div className="flex flex-wrap gap-2.5">
              <WorldButton asChild>
                <Link to={activityPath(saved.activityId)}>
                  {m.world_summary_view()}
                  <ArrowIcon />
                </Link>
              </WorldButton>
              <WorldButton variant="secondary" onClick={onDone}>
                {m.world_summary_ride_again()}
              </WorldButton>
            </div>
          </div>
        ) : confirmDiscard ? (
          <div className="grid gap-4">
            <Notice
              className="bg-[var(--w-surface)]"
              icon={<AlertIcon />}
              color="var(--w-sun)"
              title={m.world_summary_discard_title()}
              detail={m.world_summary_discard_confirm()}
            />
            <div className="flex flex-wrap gap-2.5">
              <WorldButton
                variant="danger"
                onClick={() => {
                  trackWorld(WorldEvent.ride_discarded, { too_short: false });
                  onDone();
                }}
                autoFocus
              >
                {m.world_summary_discard()}
              </WorldButton>
              <WorldButton
                variant="secondary"
                onClick={() => setConfirmDiscard(false)}
              >
                {m.world_summary_keep()}
              </WorldButton>
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            {tooShort && (
              <p className="text-sm text-[var(--w-mango)]">
                {m.world_summary_too_short()}
              </p>
            )}
            {strava && !tooShort && (
              <div
                className="flex items-center gap-3 text-sm"
                data-world-strava
              >
                {mayUpload ? (
                  <>
                    <Switch
                      id="world-strava"
                      checked={toStrava}
                      disabled={saving}
                      onCheckedChange={(checked) =>
                        updateSettings({ sendToStrava: checked })
                      }
                    />
                    <label htmlFor="world-strava">
                      {m.world_summary_strava()}
                    </label>
                  </>
                ) : (
                  <p className="text-[var(--w-mute)]">
                    {m.world_summary_strava_reconnect()}
                  </p>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2.5">
              <WorldButton
                disabled={tooShort || saving}
                onClick={() => void save()}
              >
                {saving ? m.world_summary_saving() : m.world_summary_save()}
                {!saving && <ArrowIcon />}
              </WorldButton>
              <WorldButton
                variant="ghost"
                size="sm"
                className="ml-auto"
                disabled={saving}
                onClick={() => {
                  if (!tooShort) return setConfirmDiscard(true);
                  trackWorld(WorldEvent.ride_discarded, { too_short: true });
                  onDone();
                }}
              >
                {m.world_summary_discard()}
              </WorldButton>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
