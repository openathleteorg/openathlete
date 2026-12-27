import { useOpenedRouteQuery } from '@/api/route-plan';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { type ComponentProps, type ReactNode, useState } from 'react';

import {
  COACH_ROUTE_NAME_MAX_LENGTH,
  type CoachRouteDto,
  type RouteBasis,
  SPORT_TYPE,
} from '@openathlete/shared';

import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { ScreenSkeleton } from '../ui/screen-skeleton';
import { planError } from './plan-error';
import { PlannerAccess } from './planner-access';
import { DEFAULT_SETTINGS } from './planner-settings';
import { RoutePlanner } from './route-planner';
import type { PlannedSession } from './session-preset';
import { SessionSummary } from './session-summary';
import { useSessionPreset } from './use-session-preset';

type Props = {
  session: PlannedSession;
  /** The session's athlete; the signed-in user by default */
  athleteId?: number;
  size?: ComponentProps<typeof Button>['size'];
  /** The route is saved among the user's own by then */
  onPlanned: (route: CoachRouteDto) => void;
};

/** Plans a route for a session, over the page the session is on */
export function PlanRouteButton({ size, onPlanned, ...props }: Props) {
  return (
    <PlannerButton
      size={size}
      label={m.route_plan_open()}
      title={m.route_plan_title()}
      description={props.session.name}
      data-plan-route
    >
      {(close) => (
        <SessionPlanner
          {...props}
          onPlanned={(route) => {
            close();
            onPlanned(route);
          }}
        />
      )}
    </PlannerButton>
  );
}

type EditProps = Pick<Props, 'session' | 'size' | 'onPlanned'> & {
  /** The session with the route, or one of the user's own routes */
  basedOn: RouteBasis;
  name: string;
};

/** Changes a session's route on the map and keeps the result as a new one */
export function EditRouteButton({ size, onPlanned, ...props }: EditProps) {
  return (
    <PlannerButton
      size={size}
      label={m.route_plan_edit()}
      title={m.route_plan_edit_title()}
      description={props.name}
      data-edit-route
    >
      {(close) => (
        <RouteEditor
          {...props}
          onPlanned={(route) => {
            close();
            onPlanned(route);
          }}
        />
      )}
    </PlannerButton>
  );
}

/**
 * Opens the planner. Not on a phone: its screen does not fit the map beside
 * the points.
 */
function PlannerButton({
  label,
  title,
  description,
  children,
  ...button
}: {
  size: Props['size'];
  label: string;
  title: string;
  description: string;
  children: (close: () => void) => ReactNode;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  if (isMobile) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        {...button}
      >
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="flex h-[calc(100vh-40px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[calc(100%-2rem)]"
          // Only the button closes it: a stray key or click would lose the route
          onEscapeKeyDown={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <DialogHeader className="shrink-0 border-b py-3 pr-12 pl-4 md:pr-12 md:pb-3 lg:pl-6">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="truncate">
              {description}
            </DialogDescription>
          </DialogHeader>
          {/* A submit bubbles through the dialog to the form it is opened from */}
          <div
            className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden"
            onSubmit={(event) => event.stopPropagation()}
          >
            <PlannerAccess
              newTab
              notice={(content) => (
                <div className="max-w-xl space-y-5 p-4 lg:p-6">{content}</div>
              )}
            >
              {children(() => setOpen(false))}
            </PlannerAccess>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SessionPlanner({
  session,
  athleteId,
  onPlanned,
}: Omit<Props, 'size'>) {
  const preset = useSessionPreset(session, athleteId);
  if (!preset) return <ScreenSkeleton />;
  return (
    <RoutePlanner
      className="lg:h-full"
      header={<SessionSummary preset={preset} />}
      initial={preset.settings}
      name={session.name}
      saveLabel={m.route_plan_session_save()}
      saveHint={m.route_plan_session_save_hint()}
      onSaved={onPlanned}
    />
  );
}

function RouteEditor({
  basedOn,
  name,
  session,
  onPlanned,
}: Omit<EditProps, 'size'>) {
  const {
    data: plan,
    error,
    isPending,
    refetch,
  } = useOpenedRouteQuery(basedOn);
  if (isPending) return <ScreenSkeleton />;
  if (!plan) {
    return (
      <div className="max-w-xl space-y-5 p-4 lg:p-6">
        <p className="text-muted-foreground">{planError(error)}</p>
        <Button type="button" variant="outline" onClick={() => refetch()}>
          {m.offline_retry()}
        </Button>
      </div>
    );
  }
  // Room for what the name of the changed route gets behind it
  const room =
    COACH_ROUTE_NAME_MAX_LENGTH - m.route_plan_edit_name({ name: '' }).length;
  return (
    <RoutePlanner
      className="lg:h-full"
      header={
        <p className="text-sm text-muted-foreground">
          {m.route_plan_edit_hint()}
        </p>
      }
      initial={{
        ...DEFAULT_SETTINGS,
        trail: session.sport === SPORT_TYPE.TRAIL_RUNNING,
      }}
      opened={{ plan, basedOn }}
      name={m.route_plan_edit_name({ name: name.slice(0, room) })}
      saveLabel={m.route_plan_edit_save()}
      saveHint={m.route_plan_edit_save_hint()}
      onSaved={onPlanned}
    />
  );
}
