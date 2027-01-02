import { useGetLatestMetricsQuery } from '@/api/metric';
import { useGetTrainingZones } from '@/api/training-zone';
import { m } from '@/paraglide/messages';
import { isCapacitor } from '@/utils/capacitor';
import { downloadFile } from '@/utils/csv';
import { shareFile } from '@/utils/share-file';
import { workoutFileName } from '@/utils/workout-file-name';
import {
  WorkoutFitError,
  canExportWorkoutFit,
  workoutFit,
  workoutFitLookups,
} from '@/utils/workout-fit';
import { Download, Share2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { Event } from '@openathlete/shared';

import { Button } from '../ui/button';
import { useWorkoutTimeZone } from './use-workout-time-zone';

export function WorkoutFitDownload({ event }: { event: Event }) {
  const [exporting, setExporting] = useState(false);
  const eligible = canExportWorkoutFit(event);
  const native = isCapacitor();
  const lookup =
    eligible && event.athleteId != null && workoutFitLookups(event);
  const { timeZone, pending: timeZonePending } = useWorkoutTimeZone(
    event.athleteId,
    eligible,
  );
  const { data: zones, isLoading: zonesLoading } = useGetTrainingZones(
    event.athleteId ?? 0,
    { enabled: !!lookup && lookup.zones },
  );
  const { data: metrics, isLoading: metricsLoading } = useGetLatestMetricsQuery(
    event.athleteId ?? undefined,
    { enabled: !!lookup && lookup.metrics },
  );
  if (!eligible) return null;

  const exportWorkout = async () => {
    setExporting(true);
    try {
      const bytes = await workoutFit(event, { zones, metrics });
      const name = workoutFileName(event, 'fit', timeZone);
      const file = new File([bytes.slice()], name, {
        type: 'application/octet-stream',
      });
      if (native) await shareFile(file, { title: name });
      else downloadFile(name, file);
    } catch (error) {
      if (error instanceof WorkoutFitError) {
        const messages = {
          limit: m.workout_fit_limit,
          reference: m.workout_fit_reference,
          unsupported: m.workout_fit_unsupported,
        };
        toast.error(messages[error.reason]());
      } else toast.error(m.file_export_failed());
    } finally {
      setExporting(false);
    }
  };

  const Icon = native ? Share2 : Download;
  return (
    <Button
      type="button"
      variant="outline"
      onClick={exportWorkout}
      disabled={exporting || timeZonePending || zonesLoading || metricsLoading}
      aria-busy={exporting}
      data-workout-fit-download
    >
      <Icon className="size-4" />
      {native
        ? m.share_file_format({ format: 'FIT' })
        : m.activity_fit_download()}
    </Button>
  );
}
