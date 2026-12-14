import { m } from '@/paraglide/messages';
import { ActivityCompareView } from '@/views/dashboard/activity-compare-view';
import { ActivityView } from '@/views/dashboard/activity-view';
import { useParams } from 'react-router-dom';

const isEventId = (id: number) => Number.isInteger(id) && id > 0;

function NotFound() {
  return (
    <p className="p-4 text-muted-foreground" data-activity-not-found>
      {m.activity_not_found()}
    </p>
  );
}

export function ActivityPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const id = Number(eventId);

  if (!isEventId(id)) return <NotFound />;
  return <ActivityView eventId={id} />;
}

export function ActivityComparePage() {
  const params = useParams<{ eventId: string; otherEventId: string }>();
  const id = Number(params.eventId);
  const otherId = Number(params.otherEventId);

  if (!isEventId(id) || !isEventId(otherId)) return <NotFound />;
  return <ActivityCompareView eventId={id} otherEventId={otherId} />;
}
