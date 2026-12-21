import { useGetEventStreamQuery } from '@/api/event';
import { EventAPI } from '@/api/event/event.api';
import { m } from '@/paraglide/messages';
import { isCapacitor } from '@/utils/capacitor';
import { downloadFile } from '@/utils/csv';
import { cn } from '@/utils/shadcn';
import { shareFile } from '@/utils/share-file';
import { Download, Share2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { ActivityEvent } from '@openathlete/shared';

import { Button } from '../ui/button';
import { activityFileName } from './activity-file-name';
import {
  ACTIVITY_STREAM_KEYS,
  ACTIVITY_STREAM_RESOLUTION,
} from './activity-stream-keys';

/**
 * Saves an activity as a file: its GPS track as GPX, to follow it again, and
 * the whole recording as FIT, for analysis tools such as WKO. Each shows only
 * when the activity has what the file needs, read from the stream the details
 * already load, with no extra request. Native apps share the file through
 * the system share sheet.
 */
export function ActivityDownloadButtons({
  event,
  className,
}: {
  event: ActivityEvent;
  className?: string;
}) {
  const native = isCapacitor();
  const Icon = native ? Share2 : Download;
  const [exporting, setExporting] = useState<'gpx' | 'fit' | null>(null);
  const { data: stream } = useGetEventStreamQuery(
    event.eventId,
    ACTIVITY_STREAM_RESOLUTION,
    ACTIVITY_STREAM_KEYS,
  );
  if (!stream?.time?.length) return null;
  const hasRoute = !!stream.latlng?.some((point) => point.length === 2);

  const download = async (format: 'gpx' | 'fit') => {
    if (exporting) return;
    setExporting(format);
    try {
      const name = activityFileName(event, format);
      const blob =
        format === 'gpx'
          ? await EventAPI.getEventGpx(event.eventId)
          : await EventAPI.getEventFit(event.eventId);
      if (native) {
        await shareFile(new File([blob], name, { type: blob.type }), {
          title: name,
        });
      } else {
        downloadFile(name, blob);
      }
    } catch {
      toast.error(
        native
          ? m.file_export_failed()
          : format === 'gpx'
            ? m.activity_gpx_download_failed()
            : m.activity_fit_download_failed(),
      );
    } finally {
      setExporting(null);
    }
  };

  const gpxLabel = native
    ? m.share_file_format({ format: 'GPX' })
    : m.activity_gpx_download();
  const fitLabel = native
    ? m.share_file_format({ format: 'FIT' })
    : m.activity_fit_download();

  return (
    <div className={cn('flex gap-2', className)}>
      {hasRoute && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="max-md:h-11"
          onClick={() => download('gpx')}
          disabled={exporting !== null}
          aria-busy={exporting === 'gpx'}
          aria-label={gpxLabel}
          title={gpxLabel}
          data-gpx-download
        >
          <Icon className="size-4" />
          GPX
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="max-md:h-11"
        onClick={() => download('fit')}
        disabled={exporting !== null}
        aria-busy={exporting === 'fit'}
        aria-label={fitLabel}
        title={fitLabel}
        data-fit-download
      >
        <Icon className="size-4" />
        FIT
      </Button>
    </div>
  );
}
