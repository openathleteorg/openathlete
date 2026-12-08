import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { Heart } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { ActivityEvent } from '@openathlete/shared';

import { useSetRecentRecord } from './use-set-recent-record';
import { useSupporterNudge } from './use-supporter-nudge';

interface P {
  event: ActivityEvent;
  isMyActivity: boolean;
}

/**
 * Under the records of a recent activity of one's own that set an all-time
 * best: a moment of pride, and a quiet word about what keeps the app free.
 */
export function ActivityRecordNudge({ event, isMyActivity }: P) {
  const posthog = usePostHog();
  const [later, setLater] = useState(false);
  const setRecord = useSetRecentRecord({ event, isMyActivity });
  const visible = useSupporterNudge(
    'record_activity',
    String(event.eventId),
    setRecord === true,
  );
  if (!visible || later) return null;

  return (
    <div
      className="col-span-2 flex flex-col gap-3 rounded-xl border border-dashed p-4 sm:flex-row sm:items-center"
      data-supporter-nudge="record_activity"
    >
      <p className="flex-1 text-sm text-pretty text-muted-foreground">
        {m.supporter_nudge_record()}
      </p>
      <div className="flex gap-2">
        <Button asChild size="sm" className="h-11 sm:h-9">
          <Link
            to={`${getPath(['dashboard', 'settings'])}?tab=subscription&source=record_activity`}
            onClick={() =>
              posthog?.capture(AnalyticsEvent.supporter_nudge_clicked, {
                source: 'record_activity',
              })
            }
          >
            <Heart className="size-4" />
            {m.supporter_nudge_cta()}
          </Link>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-11 sm:h-9"
          onClick={() => setLater(true)}
        >
          {m.supporter_nudge_later()}
        </Button>
      </div>
    </div>
  );
}
