import { LoadingScreen } from '@/components/loading-screen';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { rememberCompetitionImport } from '@/utils/competition-import';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useMemo, useRef } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';

import { parseAddCompetitionParams } from '@openathlete/shared';

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-16 pt-[calc(var(--safe-top)+4rem)] pb-[calc(var(--safe-bottom)+4rem)]">
      <div className="flex w-full max-w-md flex-col items-center gap-6 text-center">
        {children}
      </div>
    </section>
  );
}

/**
 * Where an "Add to OpenAthlete" link of another site leads. Nothing is
 * written here: the race waits in the browser until the dashboard opens it
 * in the event dialog, for the athlete to check and save.
 */
export function AddCompetitionView() {
  const [searchParams] = useSearchParams();
  const { authenticated, loading } = useAuthContext();
  const posthog = usePostHog();
  const request = useMemo(
    () => parseAddCompetitionParams(searchParams),
    [searchParams],
  );

  const remembered = useRef(false);
  useEffect(() => {
    if (!request || remembered.current) return;
    remembered.current = true;
    rememberCompetitionImport(request);
    // The source only: the race and its links stay out of analytics
    posthog?.capture(AnalyticsEvent.competition_import_opened, {
      source: request.source ?? null,
    });
  }, [request, posthog]);

  if (!request) {
    return (
      <Shell>
        <div className="space-y-3" data-competition-import-invalid>
          <h1 className="text-2xl font-semibold tracking-tight">
            {m.competition_import_invalid_title()}
          </h1>
          <p className="text-base text-muted-foreground">
            {m.competition_import_invalid_description()}
          </p>
        </div>
        <Button asChild variant="outline" className="h-11">
          <Link to="/">{m.join_link_open_app()}</Link>
        </Button>
      </Shell>
    );
  }
  if (loading) return <LoadingScreen />;
  if (authenticated) {
    return <Navigate to={getPath(['dashboard', 'calendar'])} replace />;
  }

  return (
    <Shell>
      <div className="space-y-3" data-competition-import-signed-out>
        <h1 className="text-2xl font-semibold tracking-tight">
          {m.competition_import_signed_out_title({ name: request.name })}
        </h1>
        <p className="text-base text-muted-foreground">
          {m.competition_import_signed_out_description()}
        </p>
      </div>
      <div className="flex w-full flex-col gap-2">
        <Button asChild className="h-11 w-full">
          <Link to={getPath(['auth', 'createAccount'])}>
            {m.join_link_create_account()}
          </Link>
        </Button>
        <Button asChild variant="outline" className="h-11 w-full">
          <Link to={getPath(['auth', 'login'])}>{m.join_link_log_in()}</Link>
        </Button>
      </div>
    </Shell>
  );
}
