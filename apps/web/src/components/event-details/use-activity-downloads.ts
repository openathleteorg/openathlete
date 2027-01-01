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

type Download = 'gpx' | 'fit' | 'original';

/**
 * Saves an activity as a file: its GPS track as GPX, to follow it again, and
 * the whole recording as FIT, for analysis tools such as WKO. Each is there
 * only when the activity has what the file needs, read from the stream the
 * details already load, with no extra request. The file it was imported from
 * comes too, when the instance kept it. The iOS and Android apps, whose
 * web view has no download folder, hand it to the system share sheet.
 */
export function useActivityDownloads(event: ActivityEvent | undefined) {
  const native = isCapacitor();
  const [exporting, setExporting] = useState<Download | null>(null);
  const { data: stream } = useGetEventStreamQuery(
    event?.eventId ?? 0,
    ACTIVITY_STREAM_RESOLUTION,
    ACTIVITY_STREAM_KEYS,
    !!event,
  );
  if (!event) return [];
  const hasRecording = !!stream?.time?.length;
  const hasRoute =
    hasRecording && !!stream.latlng?.some((point) => point.length === 2);
  const originalFormat = event.originalFileFormat?.toLowerCase();

  const download = async (format: Download) => {
    if (exporting) return;
    setExporting(format);
    try {
      const name =
        format === 'original'
          ? activityFileName(event, originalFormat ?? 'fit', '-original')
          : activityFileName(event, format);
      const blob =
        format === 'gpx'
          ? await EventAPI.getEventGpx(event.eventId)
          : format === 'fit'
            ? await EventAPI.getEventFit(event.eventId)
            : await EventAPI.getEventOriginalFile(event.eventId);
      if (native) {
        await shareFile(new File([blob], name, { type: blob.type }), {
          title: name,
        });
      } else {
        downloadFile(name, blob);
      }
    } catch {
      toast.error(
        native || format === 'original'
          ? m.file_export_failed()
          : format === 'gpx'
            ? m.activity_gpx_download_failed()
            : m.activity_fit_download_failed(),
      );
    } finally {
      setExporting(null);
    }
  };

  const item = (
    format: Download,
    downloadLabel: string,
    shareLabel = m.share_file_format({ format: format.toUpperCase() }),
  ) => ({
    format,
    name: format === 'original' ? m.activity_original() : format.toUpperCase(),
    native,
    exporting,
    label: native ? shareLabel : downloadLabel,
    run: () => download(format),
  });

  return [
    ...(hasRoute ? [item('gpx', m.activity_gpx_download())] : []),
    ...(hasRecording ? [item('fit', m.activity_fit_download())] : []),
    ...(originalFormat
      ? [
          item(
            'original',
            m.activity_original_download(),
            m.activity_original_share(),
          ),
        ]
      : []),
  ];
}
