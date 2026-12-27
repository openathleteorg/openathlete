import { useRoutingServiceQuery } from '@/api/routing-service';
import { Button } from '@/components/ui/button';
import { ScreenSkeleton } from '@/components/ui/screen-skeleton';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { type ReactNode, useEffect } from 'react';
import { Link } from 'react-router-dom';

const CONNECTIONS = `${getPath(['dashboard', 'settings'])}?tab=connectors`;

type Props = {
  /** Around what is missing */
  notice: (content: ReactNode) => ReactNode;
  /** Settings open beside this page, which holds something not saved yet */
  newTab?: boolean;
  children: ReactNode;
};

/** The planner for users with a key of their own, or what they need first */
export function PlannerAccess({ notice, newTab, children }: Props) {
  const { data, isPending, refetch } = useRoutingServiceQuery();
  const connected = data?.state === 'connected';

  // Back from the settings' tab, where the key was added
  useEffect(() => {
    if (!newTab || connected) return;
    const check = () => void refetch();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [newTab, connected, refetch]);

  if (isPending) return <ScreenSkeleton />;
  if (!data) {
    return notice(
      <>
        <p className="text-muted-foreground">{m.route_key_load_failed()}</p>
        <Button variant="outline" onClick={() => refetch()}>
          {m.offline_retry()}
        </Button>
      </>,
    );
  }
  if (!connected) {
    return notice(
      <>
        <p className="text-muted-foreground">
          {data.state === 'key_rejected'
            ? m.route_key_no_longer_accepted()
            : m.route_plan_needs_key()}
        </p>
        <Button asChild>
          <Link to={CONNECTIONS} target={newTab ? '_blank' : undefined}>
            {m.route_plan_set_up_key()}
          </Link>
        </Button>
      </>,
    );
  }
  return children;
}
