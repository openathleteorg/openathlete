import { cn } from '@/utils/shadcn';
import { Download, Share2 } from 'lucide-react';

import { ActivityEvent } from '@openathlete/shared';

import { Button } from '../ui/button';
import { useActivityDownloads } from './use-activity-downloads';

export function ActivityDownloadButtons({
  event,
  className,
}: {
  event: ActivityEvent;
  className?: string;
}) {
  const downloads = useActivityDownloads(event);
  if (!downloads.length) return null;

  return (
    <div className={cn('flex gap-2', className)}>
      {downloads.map(({ format, label, native, exporting, run }) => {
        const Icon = native ? Share2 : Download;
        return (
          <Button
            key={format}
            type="button"
            variant="outline"
            size="sm"
            className="max-md:h-11"
            onClick={run}
            disabled={exporting !== null}
            aria-busy={exporting === format}
            aria-label={label}
            title={label}
            {...{ [`data-${format}-download`]: true }}
          >
            <Icon className="size-4" />
            {format.toUpperCase()}
          </Button>
        );
      })}
    </div>
  );
}
