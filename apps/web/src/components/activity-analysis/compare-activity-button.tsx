import { m } from '@/paraglide/messages';
import { activityComparePath } from '@/routes/paths';
import { GitCompareArrows } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ActivityEvent } from '@openathlete/shared';

import { Button } from '../ui/button';
import { CompareActivityDialog } from './compare-activity-dialog';

/** Opens the comparison of an activity with another of its athlete's */
export function CompareActivityButton({
  event,
}: {
  event: Pick<ActivityEvent, 'eventId' | 'sport' | 'athleteId'>;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!event.athleteId) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="max-md:h-11"
        onClick={() => setOpen(true)}
        title={m.activity_compare_pick_title()}
        data-activity-compare
      >
        <GitCompareArrows className="size-4" />
        {m.activity_compare()}
      </Button>
      <CompareActivityDialog
        event={event}
        open={open}
        onOpenChange={setOpen}
        onPick={(otherEventId) => {
          setOpen(false);
          navigate(activityComparePath(event.eventId, otherEventId));
        }}
      />
    </>
  );
}
