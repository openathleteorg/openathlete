import { useCreatePlannedCoachRouteMutation } from '@/api/coach-route';
import { usePlanRouteMutation, useSnapPointMutation } from '@/api/route-plan';
import { NameDialog } from '@/components/clubs/name-dialog';
import { coachRouteError } from '@/components/coach-routes/upload-error';
import { PlaceField } from '@/components/route-planner/place-field';
import { planError, waitAfter } from '@/components/route-planner/plan-error';
import { PlanResult } from '@/components/route-planner/plan-result';
import { PlannerMap } from '@/components/route-planner/planner-map';
import { PlannerOptions } from '@/components/route-planner/planner-options';
import {
  DEFAULT_SETTINGS,
  type InvalidField,
  type PlannerSettings,
  readSettings,
} from '@/components/route-planner/planner-settings';
import {
  EMPTY_PLANNER,
  END_ID,
  type RouteShape,
  START_ID,
  clickTarget,
  convertsLoop,
  goesNowhere,
  isFixed,
  keptLegs,
  openRoute,
  plannerReducer,
  pointsOf,
  positionsOf,
  shownRoute,
} from '@/components/route-planner/planner-state';
import { useCountdown } from '@/components/route-planner/use-countdown';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { ArrowDown, ArrowUp, LocateFixed, Plus, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useReducer, useState } from 'react';
import { toast } from 'sonner';

import {
  COACH_ROUTE_NAME_MAX_LENGTH,
  type CoachRouteDto,
  MAX_LOOP_DISTANCE,
  MAX_WAYPOINTS,
  METERS_PER_FOOT,
  MIN_LOOP_DISTANCE,
  type PlaceDto,
  type PlanRouteInput,
  ROUTE_PLAN_CREDIT,
  type RouteBasis,
  type RoutePlanDto,
  type RoutePosition,
} from '@openathlete/shared';

/** Metres; a point moved less than this was on the way already */
const SNAP_NOTED = 2;

type Props = {
  className?: string;
  /** Above the form */
  header: ReactNode;
  /** What the form starts with */
  initial?: PlannerSettings;
  /** The route to change, instead of planning one from nothing */
  opened?: { plan: RoutePlanDto; basedOn: RouteBasis };
  /** Suggested instead of the length */
  name?: string;
  saveLabel: string;
  /** Beside the name, what else saving does */
  saveHint?: string;
  /** Once the route is among the user's own */
  onSaved: (route: CoachRouteDto) => void;
};

/** The map, and beside it the points and wishes a route is planned from */
export function RoutePlanner({
  className,
  header,
  initial = DEFAULT_SETTINGS,
  opened,
  name,
  saveLabel,
  saveHint,
  onSaved,
}: Props) {
  const units = useUnits();
  const planRoute = usePlanRouteMutation();
  const snapPoint = useSnapPointMutation();
  const save = useCreatePlannedCoachRouteMutation();
  const [state, dispatch] = useReducer(
    plannerReducer,
    opened ? openRoute(opened.plan) : EMPTY_PLANNER,
  );
  const [settings, setSettings] = useState(initial);
  const [invalid, setInvalid] = useState<InvalidField | 'points' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** After too many requests in a minute: seconds until planning goes on */
  const [wait, startWait] = useCountdown();
  const [refused, setRefused] = useState(false);
  /** About the last click, shown on the map: the form is out of sight then */
  const [note, setNote] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ at: RoutePosition } | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [naming, setNaming] = useState(false);
  /** What the routes shown were asked for */
  const [asked, setAsked] = useState<PlanRouteInput | null>(null);

  const fixed = isFixed(state);
  const route = shownRoute(state);
  const busy = planRoute.isPending;
  const full = state.waypoints.length >= MAX_WAYPOINTS;
  const height = (metres: number) =>
    `${units.elevation(metres)} ${units.elevationLabel}`;
  const length = (metres: number) =>
    `${units.formatDist(metres)} ${units.distanceUnit}`;

  /** Puts a point on the map, and then on the nearest way */
  const place = async (id: number, at: RoutePosition) => {
    dispatch({ type: 'place', id, at });
    setInvalid(null);
    setNote(null);
    try {
      // Not mutate(): its callbacks are dropped once another point is set
      const { point, distance, radius } = await snapPoint.mutateAsync({
        point: at,
        trail: settings.trail,
      });
      if (!point) {
        setNote(m.route_plan_snap_none({ radius: height(radius) }));
        return;
      }
      dispatch({ type: 'snap', id, from: at, to: point });
      if (distance >= SNAP_NOTED)
        setNote(m.route_plan_snapped({ distance: height(distance) }));
    } catch (failure) {
      // The point stays where it is: planning finds the way to it by itself
      setNote(planError(failure));
    }
  };

  const click = (at: RoutePosition) => {
    const id = clickTarget(state);
    if (id === state.nextId && full)
      setNote(m.route_plan_max_waypoints({ max: MAX_WAYPOINTS }));
    else void place(id, at);
  };

  const clickRoute = (at: RoutePosition, routeIndex: number) => {
    const action = { type: 'insert', at, routeIndex } as const;
    if (plannerReducer(state, action) === state) {
      setNote(m.route_plan_max_waypoints({ max: MAX_WAYPOINTS }));
      return;
    }
    setNote(
      convertsLoop(state)
        ? m.route_plan_converted()
        : m.route_plan_waypoint_added(),
    );
    dispatch(action);
  };

  const locate = () => {
    const failed = () => void toast.error(m.route_plan_locate_failed());
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const at: RoutePosition = [coords.latitude, coords.longitude];
      void place(START_ID, at);
      setFocus({ at });
    }, failed);
  };

  const plan = (body: PlanRouteInput) => {
    setError(null);
    setRefused(false);
    setNote(null);
    setHovered(null);
    planRoute.mutate(body, {
      onSuccess: (result) => {
        setAsked(body);
        if (result.limited?.by.per === 'minute')
          startWait(result.limited.by.retryAfter);
        dispatch({
          type: 'planned',
          plan: result,
          through: body.points.length > 1,
        });
      },
      onError: (failure) => {
        const seconds = waitAfter(failure);
        if (seconds === undefined) return setError(planError(failure));
        setRefused(true);
        startWait(seconds);
      },
    });
  };
  // Gone by itself once planning goes on
  const problem =
    error ?? (refused && wait > 0 ? m.route_plan_error_fast() : null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const points = positionsOf(state);
    if (!points) {
      setInvalid('points');
      setError(m.route_plan_points_missing());
      return;
    }
    const read = readSettings(
      settings,
      {
        distance: 1 / units.distanceValue(1),
        elevation: units.unitSystem === 'IMPERIAL' ? METERS_PER_FOOT : 1,
      },
      !fixed,
    );
    if ('invalid' in read) {
      setInvalid(read.invalid);
      setError(
        read.invalid === 'distance'
          ? m.route_plan_distance_invalid({
              min: length(MIN_LOOP_DISTANCE),
              max: length(MAX_LOOP_DISTANCE),
            })
          : m.route_plan_number_invalid(),
      );
      return;
    }
    setInvalid(null);
    if (goesNowhere(state)) {
      setError(m.route_plan_edit_loop_empty());
      return;
    }
    plan({ ...read.body, points, kept: keptLegs(state) });
  };

  const hint = !state.start.at
    ? m.route_plan_hint_start()
    : state.shape === 'oneway' && !state.end.at
      ? m.route_plan_hint_end()
      : route
        ? m.route_plan_hint_route()
        : m.route_plan_hint_waypoint();

  /** What every address field needs */
  const field = (id: number) => ({
    invalid: invalid === 'points',
    onType: (label: string) => dispatch({ type: 'type', id, label }),
    onPlace: ({ label, point }: PlaceDto) => {
      dispatch({ type: 'place', id, at: point, label });
      setFocus({ at: point });
    },
  });

  return (
    <div
      className={cn(
        'flex w-full flex-col lg:grid lg:grid-cols-[22rem_minmax(0,1fr)]',
        className,
      )}
    >
      <div className="relative h-[45dvh] lg:order-last lg:h-auto">
        <PlannerMap
          className="size-full"
          points={pointsOf(state)}
          route={route}
          stale={state.stale}
          focus={focus}
          hovered={hovered}
          disabled={busy}
          onClick={click}
          onRouteClick={clickRoute}
          onMove={(id, at) => void place(id, at)}
        />
        <p
          role="status"
          className="pointer-events-none absolute top-3 right-3 left-14 mx-auto w-fit max-w-md rounded-md bg-background/95 px-3 py-2 text-sm shadow-md"
          data-planner-note
        >
          {note ?? hint}
        </p>
      </div>

      <div className="min-w-0 space-y-6 p-4 pb-24 lg:overflow-y-auto lg:p-6">
        {header}

        <form className="space-y-6" onSubmit={submit} noValidate>
          <fieldset disabled={busy} className="min-w-0 space-y-6">
            {!state.edit && (
              <Shape
                shape={state.shape}
                onChange={(shape) => dispatch({ type: 'shape', shape })}
              />
            )}

            <div className="space-y-3">
              <PlaceField
                point={state.start}
                label={m.route_plan_start()}
                {...field(START_ID)}
              >
                <Button
                  variant="outline"
                  size="icon"
                  type="button"
                  aria-label={m.route_plan_locate()}
                  title={m.route_plan_locate()}
                  onClick={locate}
                >
                  <LocateFixed />
                </Button>
              </PlaceField>

              <fieldset className="min-w-0 space-y-2">
                <legend className="mb-1.5 text-sm font-medium">
                  {m.route_plan_waypoints()}
                </legend>
                {state.waypoints.length > 0 && (
                  <ol className="space-y-2">
                    {state.waypoints.map(({ id, ...point }, i) => {
                      const name = m.route_plan_waypoint({ number: i + 1 });
                      return (
                        <li key={id} className="flex gap-2">
                          <span
                            aria-hidden
                            className="w-5 shrink-0 pt-2 text-sm text-muted-foreground tabular-nums"
                          >
                            {i + 1}
                          </span>
                          <PlaceField
                            point={{ id, ...point }}
                            label={name}
                            hideLabel
                            {...field(id)}
                          >
                            <PointButton
                              label={m.monitoring_move_up({ name })}
                              disabled={i === 0}
                              onClick={() =>
                                dispatch({ type: 'move', id, by: -1 })
                              }
                            >
                              <ArrowUp />
                            </PointButton>
                            <PointButton
                              label={m.monitoring_move_down({ name })}
                              disabled={i === state.waypoints.length - 1}
                              onClick={() =>
                                dispatch({ type: 'move', id, by: 1 })
                              }
                            >
                              <ArrowDown />
                            </PointButton>
                            <PointButton
                              label={`${m.remove()}: ${name}`}
                              onClick={() => dispatch({ type: 'remove', id })}
                            >
                              <X />
                            </PointButton>
                          </PlaceField>
                        </li>
                      );
                    })}
                  </ol>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={full}
                  onClick={() => dispatch({ type: 'add' })}
                >
                  <Plus />
                  {m.route_plan_add_waypoint()}
                </Button>
              </fieldset>

              {state.shape === 'oneway' && (
                <PlaceField
                  point={state.end}
                  label={m.route_plan_end()}
                  {...field(END_ID)}
                />
              )}
            </div>

            {fixed ? (
              <p className="text-sm text-muted-foreground">
                {m.route_plan_distance_from_points()}
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="route-distance">
                  {m.distance()} ({units.distanceUnit})
                </Label>
                <Input
                  id="route-distance"
                  inputMode="decimal"
                  value={settings.distance}
                  aria-invalid={invalid === 'distance'}
                  onChange={(event) =>
                    setSettings({ ...settings, distance: event.target.value })
                  }
                />
              </div>
            )}

            <PlannerOptions
              settings={settings}
              onChange={setSettings}
              invalid={invalid === 'points' ? null : invalid}
              fixed={fixed}
            />
          </fieldset>
          {problem && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {problem}
            </p>
          )}
          <Button
            type="submit"
            className="w-full tabular-nums"
            isLoading={busy}
            disabled={busy || wait > 0}
          >
            {wait > 0
              ? m.route_plan_wait({ seconds: wait })
              : fixed
                ? m.route_plan_calculate()
                : m.route_plan_suggest()}
          </Button>
        </form>

        {state.plan && route && (asked || opened) && (
          <div className={cn('space-y-4 border-t pt-6', busy && 'opacity-50')}>
            {state.stale && (
              <p role="status" className="text-sm font-medium">
                {m.route_plan_stale()}
              </p>
            )}
            {state.plan.limited && (
              <p role="status" className="text-sm" data-plan-limited>
                {(state.plan.limited.by.per === 'day'
                  ? m.route_plan_limited_day
                  : m.route_plan_limited_minute)({
                  compared: state.plan.compared,
                  asked: state.plan.limited.asked,
                })}
              </p>
            )}
            <PlanResult
              routes={state.plan.routes}
              selected={state.selected}
              onSelect={(index) => {
                setHovered(null);
                dispatch({ type: 'select', index });
              }}
              checked={
                asked !== null &&
                (asked.terrain !== 'any' ||
                  asked.minAscent !== undefined ||
                  asked.maxAscent !== undefined ||
                  asked.maxGrade !== undefined)
              }
              hovered={hovered}
              onHover={setHovered}
            >
              <Button
                disabled={state.stale || busy || state.edit?.changed === false}
                onClick={() => setNaming(true)}
              >
                {saveLabel}
              </Button>
              {asked && !state.through && (
                <Button
                  variant="outline"
                  disabled={state.stale || busy || wait > 0}
                  onClick={() => plan({ ...asked, seed: state.plan?.nextSeed })}
                >
                  {m.route_plan_more()}
                </Button>
              )}
            </PlanResult>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{ROUTE_PLAN_CREDIT}</p>
      </div>

      {route && (
        <NameDialog
          open={naming}
          onClose={() => setNaming(false)}
          onSubmit={(typed) =>
            save.mutate(
              { name: typed, points: route.points, basedOn: opened?.basedOn },
              {
                onSuccess: onSaved,
                onError: (failure) => toast.error(coachRouteError(failure)),
              },
            )
          }
          title={m.route_plan_save()}
          description={saveHint}
          label={m.name()}
          submitLabel={m.save()}
          maxLength={COACH_ROUTE_NAME_MAX_LENGTH}
          defaultValue={
            name?.trim().slice(0, COACH_ROUTE_NAME_MAX_LENGTH) ||
            (state.shape === 'loop'
              ? m.route_plan_loop_name({ distance: length(route.distance) })
              : m.route_plan_route_name({ distance: length(route.distance) }))
          }
          isLoading={save.isPending}
        />
      )}
    </div>
  );
}

function PointButton({
  label,
  ...props
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="w-7"
      aria-label={label}
      title={label}
      {...props}
    />
  );
}

function Shape({
  shape,
  onChange,
}: {
  shape: RouteShape;
  onChange: (shape: RouteShape) => void;
}) {
  const options = [
    ['loop', m.route_plan_loop(), m.route_plan_loop_hint()],
    ['oneway', m.route_plan_oneway(), m.route_plan_oneway_hint()],
  ] as const;
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">
        {m.route_plan_shape()}
      </legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(([value, label, hint]) => (
          <label
            key={value}
            className="relative cursor-pointer rounded-md border px-3 py-2 text-center text-sm font-medium has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name="route-shape"
              className="sr-only"
              checked={shape === value}
              onChange={() => onChange(value)}
            />
            {label}
            <span className="block text-xs font-normal">{hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
