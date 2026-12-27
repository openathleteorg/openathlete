import { PlannerAccess } from '@/components/route-planner/planner-access';
import { RoutePlanner } from '@/components/route-planner/route-planner';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-title';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

const LIBRARY = getPath(['dashboard', 'routes']);

const notice = (content: ReactNode) => (
  <div className="mx-auto w-full max-w-xl space-y-5 p-4 md:p-8">
    <PageTitle desktopOnly>{m.route_plan_title()}</PageTitle>
    {content}
  </div>
);

/**
 * Planning a route by hand: for a computer or a tablet, and for users with a
 * key of their own. A phone's screen does not fit the map beside the points.
 */
export function RoutePlannerView() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  if (isMobile) {
    return notice(
      <>
        <p className="text-muted-foreground">{m.route_plan_phone_hint()}</p>
        <Button asChild className="max-md:h-11">
          <Link to={LIBRARY}>{m.coach_routes()}</Link>
        </Button>
      </>,
    );
  }
  return (
    <PlannerAccess notice={notice}>
      <RoutePlanner
        className="lg:h-[calc(100dvh-1rem)]"
        header={
          <div className="space-y-2">
            <Button asChild variant="ghost" size="sm" className="-ml-2">
              <Link to={LIBRARY}>
                <ArrowLeft />
                {m.coach_routes()}
              </Link>
            </Button>
            <PageTitle>{m.route_plan_title()}</PageTitle>
          </div>
        }
        saveLabel={m.route_plan_save()}
        onSaved={() => {
          toast.success(m.coach_routes_saved({ count: 1 }));
          navigate(LIBRARY);
        }}
      />
    </PlannerAccess>
  );
}
