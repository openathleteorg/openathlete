import {
  useAddDemoAthleteMutation,
  useRemoveDemoAthleteMutation,
} from '@/api/coach';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { toast } from 'sonner';

import { CoachDashboardAthleteRowDto } from '@openathlete/shared';

/** Where an athlete's address would be: a demo athlete has none to show */
export function DemoBadge() {
  return (
    <Badge variant="secondary" data-demo-badge>
      {m.coach_demo_badge()}
    </Badge>
  );
}

/**
 * For a coach without athletes: a demo athlete to explore the dashboard.
 * `link` is the discreet way, under the real first steps.
 */
export function AddDemoAthlete({ link = false }: { link?: boolean }) {
  const add = useAddDemoAthleteMutation();
  const { setSpace } = useSpaceContext();
  // Not mutate's callbacks: the fresh athlete list unmounts this button
  // before they run. Once it is fresh, the coach space stays open.
  const start = () =>
    add.mutateAsync().then(
      () => setSpace('COACH'),
      () => toast.error(m.coach_demo_add_failed()),
    );
  if (link) {
    return (
      <Button
        variant="link"
        className="h-11 px-0 text-muted-foreground"
        disabled={add.isPending}
        data-demo-athlete-add
        onClick={start}
      >
        {add.isPending ? m.loading() : m.coach_demo_link()}
      </Button>
    );
  }
  return (
    <div className="space-y-2 border-t pt-4">
      <p className="text-sm text-pretty text-muted-foreground">
        {m.coach_demo_hint()}
      </p>
      <Button
        variant="outline"
        className="h-11"
        disabled={add.isPending}
        data-demo-athlete-add
        onClick={start}
      >
        {add.isPending ? m.loading() : m.coach_demo_add()}
      </Button>
    </div>
  );
}

/** Above the dashboard while the demo athlete is there: what it is, and how to remove it */
export function DemoAthleteNotice({
  rows,
  className,
}: {
  rows: CoachDashboardAthleteRowDto[];
  className?: string;
}) {
  const remove = useRemoveDemoAthleteMutation();
  const demo = rows.find((row) => row.demo);
  if (!demo) return null;
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted px-4 py-3 text-sm',
        className,
      )}
      data-demo-athlete-notice
    >
      <p className="text-pretty">
        {m.coach_demo_notice({
          name: `${demo.firstName ?? ''} ${demo.lastName ?? ''}`.trim(),
        })}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={remove.isPending}
        data-demo-athlete-remove
        onClick={() =>
          remove.mutate(undefined, {
            onError: () => toast.error(m.coach_demo_remove_failed()),
          })
        }
      >
        {m.coach_demo_remove()}
      </Button>
    </div>
  );
}
