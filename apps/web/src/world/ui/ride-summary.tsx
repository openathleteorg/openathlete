import { useImportFitMutation } from '@/api/activity-import';
import { useSetRelatedActivityMutation } from '@/api/event';
import { ConfirmAction } from '@/components/confirm-action/confirm-action';
import { errorText } from '@/components/import-fit-dialog/import-error-text';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { m } from '@/paraglide/messages';
import { activityPath, getPath } from '@/routes/paths';
import { Check, Loader2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { encodeRideFit } from '../record/fit';
import type { RideRecord } from '../record/recorder';
import { summarize } from '../record/summary';
import type { WorldWorkout } from '../use-world-workout';
import { formatClock, formatKm } from './format';

/** Shorter rides are not worth an activity, and look like a false start */
const MIN_SAVE_SECONDS = 60;

type Saved = {
  activityId: number;
  link: 'linked' | 'already-done' | 'failed' | null;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white/5 p-3">
      <div className="text-xs text-white/50">{label}</div>
      <div className="font-mono text-xl tabular-nums">{value}</div>
    </div>
  );
}

/**
 * The end of a ride: what was done, then saved as a FIT activity through
 * the same import as an uploaded file, and linked to the session ridden.
 */
export function RideSummary({
  record,
  workout,
  onDiscard,
}: {
  record: RideRecord;
  workout: WorldWorkout | null;
  onDiscard: () => void;
}) {
  const summary = useMemo(() => summarize(record), [record]);
  const [name, setName] = useState(
    () => workout?.name ?? m.world_default_activity_name(),
  );
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const importFit = useImportFitMutation();
  const link = useSetRelatedActivityMutation();
  const tooShort = summary.timerS < MIN_SAVE_SECONDS;

  const save = async () => {
    setSaving(true);
    try {
      const bytes = await encodeRideFit(record, {
        productName: 'OpenAthlete World',
      });
      const stamp = new Date(record.startedAt).toISOString().slice(0, 16);
      const file = new File(
        [bytes as BlobPart],
        `openathlete-world-${stamp}.fit`,
        {
          type: 'application/octet-stream',
        },
      );
      const result = await importFit.mutateAsync({
        file,
        name: name.trim().slice(0, 100) || m.world_default_activity_name(),
      });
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
      setSaved({ activityId: result.eventId, link: linked });
    } catch (error) {
      toast.error(errorText(error, 'fit'));
    } finally {
      setSaving(false);
    }
  };

  const stats: [string, string][] = [
    [m.world_stat_duration(), formatClock(summary.timerS)],
    [m.world_stat_distance(), `${formatKm(summary.distanceM)} km`],
    [
      m.world_stat_avg_power(),
      summary.avgPowerW !== null ? `${summary.avgPowerW} W` : '–',
    ],
    [
      m.world_stat_np(),
      summary.normalizedPowerW !== null ? `${summary.normalizedPowerW} W` : '–',
    ],
    [m.world_stat_work(), `${Math.round(summary.workJ / 1000)} kJ`],
    [
      m.world_stat_avg_hr(),
      summary.avgHeartRateBpm !== null ? `${summary.avgHeartRateBpm} bpm` : '–',
    ],
    [
      m.world_stat_avg_cadence(),
      summary.avgCadenceRpm !== null ? `${summary.avgCadenceRpm} rpm` : '–',
    ],
    [m.world_stat_ascent(), `${summary.ascentM} m`],
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_top,var(--world-dusk),var(--world-night)_70%)] text-white">
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 p-6 pt-[calc(var(--safe-top)+1.5rem)]">
        <h1 className="text-2xl font-semibold">{m.world_summary_title()}</h1>
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          data-world-summary
        >
          {stats.map(([label, value]) => (
            <Stat key={label} label={label} value={value} />
          ))}
        </div>

        {saved ? (
          <div className="space-y-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-4">
            <p className="flex items-center gap-2 font-medium">
              <Check className="size-5 text-emerald-300" />
              {m.world_summary_saved()}
            </p>
            {saved.link === 'linked' && workout && (
              <p className="text-sm text-white/70">
                {m.world_summary_linked({ name: workout.name })}
              </p>
            )}
            {saved.link === 'already-done' && (
              <p className="text-sm text-amber-200">
                {m.world_summary_already_done()}
              </p>
            )}
            {saved.link === 'failed' && (
              <p className="text-sm text-amber-200">
                {m.world_summary_link_failed()}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="secondary">
                <Link to={activityPath(saved.activityId)}>
                  {m.world_summary_view()}
                </Link>
              </Button>
              <Button
                asChild
                variant="ghost"
                className="text-white hover:bg-white/10"
              >
                <Link to={getPath(['dashboard', 'calendar'])}>
                  {m.world_summary_back()}
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-sm text-white/70">
                {m.world_summary_name()}
              </span>
              <Input
                value={name}
                maxLength={100}
                onChange={(event) => setName(event.target.value)}
                className="bg-white/10 text-white"
              />
            </label>
            {tooShort && (
              <p className="text-sm text-amber-200">
                {m.world_summary_too_short()}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="lg"
                className="bg-emerald-400 text-[var(--world-night)] hover:bg-emerald-300"
                disabled={tooShort || saving}
                onClick={() => void save()}
              >
                {saving && <Loader2 className="animate-spin" />}
                {saving ? m.world_summary_saving() : m.world_summary_save()}
              </Button>
              <Button
                type="button"
                size="lg"
                variant="ghost"
                className="text-white hover:bg-white/10"
                disabled={saving}
                onClick={() =>
                  tooShort ? onDiscard() : setConfirmDiscard(true)
                }
              >
                {m.world_summary_discard()}
              </Button>
            </div>
          </div>
        )}
      </main>
      <ConfirmAction
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          onDiscard();
        }}
        title={m.world_summary_discard()}
        message={m.world_summary_discard_confirm()}
        confirmText={m.world_summary_discard()}
      />
    </div>
  );
}
