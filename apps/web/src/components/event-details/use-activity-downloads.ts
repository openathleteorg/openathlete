import { useGetEventStreamQuery } from '@/api/event';
import { EventAPI } from '@/api/event/event.api';
import { m } from '@/paraglide/messages';
import { isCapacitor } from '@/utils/capacitor';
import { downloadFile } from '@/utils/csv';
import { shareFile } from '@/utils/share-file';
import { useState } from 'react';
import { toast } from 'sonner';

import { ActivityEvent } from '@openathlete/shared';

import { activityFileName } from './activity-file-name';
import {
  ACTIVITY_STREAM_KEYS,
  ACTIVITY_STREAM_RESOLUTION,
} from './activity-stream-keys';

/**
 * Saves an activity as a file: its GPS track as GPX, to follow it again, and
 * the whole recording as FIT, for analysis tools such as WKO. Each is there
 * only when the activity has what the file needs, read from the stream the
 * details already load, with no extra request. The iOS and Android apps, whose
 * web view has no download folder, hand it to the system share sheet.
 */
export function useActivityDownloads(event: ActivityEvent | undefined) {
  const native = isCapacitor();
  const [exporting, setExporting] = useState<'gpx' | 'fit' | null>(null);
  const { data: stream } = useGetEventStreamQuery(
    event?.eventId ?? 0,
    ACTIVITY_STREAM_RESOLUTION,
    ACTIVITY_STREAM_KEYS,
    !!event,
  );
  if (!event || !stream?.time?.length) return [];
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

  const item = (format: 'gpx' | 'fit', downloadLabel: string) => ({
    format,
    native,
    exporting,
    label: native
      ? m.share_file_format({ format: format.toUpperCase() })
      : downloadLabel,
    run: () => download(format),
  });

  return [
    ...(hasRoute ? [item('gpx', m.activity_gpx_download())] : []),
    item('fit', m.activity_fit_download()),
  ];
}
