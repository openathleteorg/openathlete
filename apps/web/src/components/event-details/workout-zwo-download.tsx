import {
  useGetMyAthleteQuery,
  useGetMyCoachedAthletesQuery,
} from '@/api/athlete';
import { useGetLatestMetricsQuery } from '@/api/metric';
import { useGetTrainingZones } from '@/api/training-zone';
import { useGetMeQuery } from '@/api/user';
import { m } from '@/paraglide/messages';
import { isCapacitor } from '@/utils/capacitor';
import { downloadFile } from '@/utils/csv';
import {
  WorkoutZwoError,
  canExportWorkoutZwo,
  exceedsWorkoutZwoLimits,
  workoutZwo,
  workoutZwoFileName,
} from '@/utils/workout-zwo';
import { Download } from 'lucide-react';
import { useId, useMemo, useState } from 'react';

import type { Event } from '@openathlete/shared';

import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

export function WorkoutZwoDownload({ event }: { event: Event }) {
  const [open, setOpen] = useState(false);
  const limitMessageId = useId();
  const tooLarge = exceedsWorkoutZwoLimits(event);
  const [ramps, setRamps] = useState(true);
  const eligible = canExportWorkoutZwo(event) && !isCapacitor();
  const lookup = eligible && open && !tooLarge;
  const { data: me, isPending: userPending } = useGetMeQuery({
    enabled: lookup,
  });
  const athleteEnabled = lookup && !!me?.roles.includes('ATHLETE');
  const { data: myAthlete, isPending: athletePending } = useGetMyAthleteQuery({
    enabled: athleteEnabled,
  });
  const own = myAthlete?.athleteId === event.athleteId;
  const coachedEnabled =
    lookup &&
    !!me &&
    !own &&
    (!athleteEnabled || !athletePending) &&
    me.roles.includes('COACH');
  const { data: coached, isPending: coachedPending } =
    useGetMyCoachedAthletesQuery({ enabled: coachedEnabled });
  const timeZone = own
    ? me?.timeZone
    : coached?.find((a) => a.athleteId === event.athleteId)?.user?.timeZone;
  const { data: zones, isPending: zonesPending } = useGetTrainingZones(
    event.athleteId ?? 0,
    { enabled: lookup && event.athleteId != null },
  );
  const { data: metrics, isPending } = useGetLatestMetricsQuery(
    event.athleteId ?? undefined,
    { enabled: lookup },
  );
  const ftp = metrics?.FTP_CYCLING?.value;
  const loading =
    lookup &&
    (userPending ||
      (athleteEnabled && athletePending) ||
      (coachedEnabled && coachedPending) ||
      (event.athleteId != null && zonesPending));
  const preview = useMemo(() => {
    if (!eligible) return {};
    try {
      return { result: workoutZwo(event, { ftp, ramps, zones }) };
    } catch (error) {
      return {
        error: error instanceof WorkoutZwoError ? error.reason : 'unsupported',
      };
    }
  }, [event, eligible, ftp, ramps, zones]);
  if (!eligible) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={tooLarge}
        aria-describedby={tooLarge ? limitMessageId : undefined}
        data-workout-zwo-open
      >
        <Download className="size-4" />
        {m.workout_zwo_download()}
      </Button>
      {tooLarge && (
        <p
          id={limitMessageId}
          role="note"
          className="text-sm text-muted-foreground"
        >
          {m.workout_zwo_limit()}
        </p>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m.workout_zwo_title()}</DialogTitle>
            <DialogDescription>{m.workout_zwo_ftp_notice()}</DialogDescription>
          </DialogHeader>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={ramps}
              onChange={(e) => setRamps(e.target.checked)}
            />
            {m.workout_zwo_ramps()}
          </label>
          <p className="text-sm text-muted-foreground">
            {m.workout_zwo_ranges()}
          </p>
          <p className="text-sm text-muted-foreground">
            {m.workout_zwo_notes()}
          </p>
          {preview.result?.hasFreeRide && (
            <p role="note" className="text-sm">
              {m.workout_zwo_free_ride()}
            </p>
          )}
          {loading && <p role="status">{m.loading()}</p>}
          {preview.error && !loading && (
            <p role="alert" className="text-sm text-destructive">
              {preview.error === 'ftp'
                ? isPending
                  ? m.loading()
                  : m.workout_zwo_ftp_missing()
                : preview.error === 'limit'
                  ? m.workout_zwo_limit()
                  : m.workout_zwo_unsupported()}
            </p>
          )}
          <Button
            type="button"
            disabled={loading || !preview.result}
            data-workout-zwo-download
            onClick={() => {
              if (preview.result && !loading)
                downloadFile(
                  workoutZwoFileName(event, timeZone),
                  new Blob([preview.result.xml], {
                    type: 'application/xml;charset=utf-8',
                  }),
                );
            }}
          >
            <Download className="size-4" />
            {m.workout_zwo_download()}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
