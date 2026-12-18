import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import { type ReactNode, useMemo } from 'react';
import { Link } from 'react-router-dom';

import { WorldLogo } from '../brand/world-logo';
import type { IslandRoute } from '../island/routes';
import { type Route, routeLength } from '../route/route';
import type { WorldWorkout } from '../use-world-workout';
import { formatDuration, formatKm } from './format';
import { Chip, SessionBlocks, WorldButton } from './kit';
import { ArrowIcon, CloseIcon, GearIcon, UserIcon } from './kit/icons';
import { HubProgress } from './progress/hub-progress';
import { routeKind, routeName, routeTone } from './route-name';
import { SensorPills } from './sensor-pills';

function HubCard({
  selected,
  children,
}: {
  selected?: boolean;
  children: ReactNode;
}) {
  return (
    <article
      className="w-card flex min-h-56 flex-col gap-2.5 p-5"
      data-selected={selected || undefined}
      data-interactive={!selected || undefined}
    >
      {children}
    </article>
  );
}

/** The route's elevation, as the hub and the HUD draw it */
export function RouteSilhouette({
  route,
  className,
}: {
  route: Route;
  className?: string;
}) {
  const path = useMemo(() => {
    const elevations = route.points.map((point) => point.elevationM);
    const low = Math.min(...elevations);
    const high = Math.max(...elevations);
    const length = routeLength(route);
    const y = (elevation: number) =>
      40 - ((elevation - low) / Math.max(1, high - low)) * 32;
    // A few hundred points are plenty for a thumbnail
    const step = Math.max(1, Math.floor(route.points.length / 300));
    return route.points
      .filter((_, i) => i % step === 0 || i === route.points.length - 1)
      .map(
        (point, i) =>
          `${i ? 'L' : 'M'}${((point.distanceM / length) * 200).toFixed(1)} ${y(point.elevationM).toFixed(1)}`,
      )
      .join(' ');
  }, [route]);
  return (
    <svg
      viewBox="0 0 200 44"
      preserveAspectRatio="none"
      className={className}
      aria-hidden
    >
      <path d={`${path} L200 44 L0 44 Z`} fill="rgb(110 193 252 / 0.3)" />
      <path
        d={path}
        fill="none"
        stroke="var(--w-sky)"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * /world without a session: the world turns behind, the rider picks what to
 * do. The sensors stay in sight at the bottom.
 */
export function HubScreen({
  route,
  todayWorkout,
  ftpW,
  onRoutes,
  onStart,
  onSensors,
  onSettings,
  onRider,
  onExit,
  routes,
  onBadges,
  onWeek,
}: {
  /** Every route, for the badges */
  routes: IslandRoute[];
  onBadges: () => void;
  /** Opens the week: streak, challenges, level */
  onWeek: () => void;
  /** Opens the rider editor */
  onRider: () => void;
  route: IslandRoute;
  /** Opens the route picker */
  onRoutes: () => void;
  /** Today's planned ride, when there is one */
  todayWorkout: WorldWorkout | null;
  ftpW: number | null;
  onStart: (eventId: number | null) => void;
  onSensors: () => void;
  onSettings: () => void;
  onExit: () => void;
}) {
  const plan = todayWorkout?.plan;
  return (
    <div className="absolute inset-0 z-10 flex flex-col overflow-y-auto bg-[linear-gradient(to_top,rgb(5_12_52/0.72),rgb(5_12_52/0.25)_45%,rgb(5_12_52/0.05)_75%)] px-[clamp(16px,2.4vw,40px)] pt-[calc(var(--safe-top)+20px)] pb-[calc(var(--safe-bottom)+20px)]">
      <header className="flex items-center gap-2 sm:gap-3">
        {/* The mark alone on a phone: the buttons keep their room */}
        <WorldLogo variant="mark" className="w-9 sm:hidden" />
        <WorldLogo
          variant="horizontal"
          className="w-[min(240px,40vw)] max-sm:hidden"
        />
        <WorldButton
          variant="secondary"
          size="sm"
          className="ml-auto max-sm:hidden"
          onClick={onRider}
        >
          <UserIcon />
          {m.world_rider()}
        </WorldButton>
        <WorldButton
          variant="secondary"
          size="sm"
          icon
          className="ml-auto sm:hidden"
          aria-label={m.world_rider()}
          onClick={onRider}
        >
          <UserIcon />
        </WorldButton>
        <WorldButton
          variant="secondary"
          size="sm"
          icon
          aria-label={m.world_settings()}
          onClick={onSettings}
        >
          <GearIcon />
        </WorldButton>
        <WorldButton
          variant="secondary"
          size="sm"
          className="max-sm:hidden"
          onClick={onExit}
        >
          {m.world_exit()}
        </WorldButton>
        <WorldButton
          variant="secondary"
          size="sm"
          icon
          className="sm:hidden"
          aria-label={m.world_exit()}
          onClick={onExit}
        >
          <CloseIcon />
        </WorldButton>
      </header>

      <div className="mt-auto pt-10">
        <h1 className="sr-only">{m.world_hub_heading()}</h1>
        <HubProgress
          routes={routes}
          onShop={onRider}
          onBadges={onBadges}
          onWeek={onWeek}
        />
        <div
          className={cn(
            'grid gap-4 md:items-stretch',
            todayWorkout
              ? 'md:grid-cols-[1.3fr_1fr_1fr]'
              : 'md:grid-cols-[1fr_1fr]',
          )}
        >
          {todayWorkout && plan && (
            <HubCard selected>
              <Chip tone="solid" className="self-start">
                {m.world_hub_today()}
              </Chip>
              <h2 className="w-display text-2xl leading-tight font-bold">
                {todayWorkout.name}
              </h2>
              <p className="text-[13.5px] text-[var(--w-mute)]">
                {[
                  plan.timedSeconds > 0
                    ? formatDuration(plan.timedSeconds)
                    : null,
                  plan.hasPower ? m.world_mode_erg() : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <SessionBlocks plan={plan} ftpW={ftpW} className="mt-1 h-9" />
              <WorldButton
                className="mt-auto self-start"
                onClick={() => onStart(todayWorkout.eventId)}
              >
                {m.world_hub_go()}
                <ArrowIcon />
              </WorldButton>
            </HubCard>
          )}
          <HubCard selected={!todayWorkout}>
            <Chip tone="sky" className="self-start">
              {m.world_free_ride()}
            </Chip>
            <h2 className="w-display text-2xl leading-tight font-bold">
              {m.world_hub_free_title()}
            </h2>
            <p className="text-[13.5px] leading-snug text-[var(--w-mute)]">
              {m.world_hub_free_detail()}
            </p>
            <WorldButton
              variant={todayWorkout ? 'secondary' : 'primary'}
              size={todayWorkout ? 'sm' : 'md'}
              className="mt-auto self-start"
              onClick={() => onStart(null)}
            >
              {m.world_ride()}
              {!todayWorkout && <ArrowIcon />}
            </WorldButton>
          </HubCard>
          <HubCard>
            <span className="flex items-center gap-2">
              <Chip tone={routeTone(route)}>{routeKind(route)}</Chip>
              <span className="w-label">{m.world_hub_route()}</span>
            </span>
            <h2 className="w-display text-2xl leading-tight font-bold">
              {routeName(route)}
            </h2>
            <p className="text-[13.5px] text-[var(--w-mute)] tabular-nums">
              {formatKm(routeLength(route), 1)} km · +
              {Math.round(route.ascentM)} m
            </p>
            <RouteSilhouette route={route} className="mt-auto h-11 w-full" />
            <WorldButton
              variant="secondary"
              size="sm"
              className="self-start"
              onClick={onRoutes}
            >
              {m.world_route_change()}
            </WorldButton>
          </HubCard>
        </div>

        {ftpW === null && (
          // Without an FTP the zones, the gates' colours and the ERG
          // targets in % of FTP are guessed: a word, and where to set it
          <div
            className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 self-start rounded-[12px] border border-[rgb(255_209_102/0.35)] bg-[rgb(255_209_102/0.1)] px-3 py-2 text-[13.5px]"
            role="note"
          >
            <span className="flex items-center gap-2 text-[#ffd166]">
              <span aria-hidden>⚠</span>
              {m.world_hub_no_ftp()}
            </span>
            <Link
              to={getPath(['dashboard', 'metrics'])}
              className="font-semibold text-white underline underline-offset-2"
            >
              {m.world_hub_set_ftp()}
            </Link>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <SensorPills />
          <WorldButton variant="ghost" size="sm" onClick={onSensors}>
            {m.world_hub_sensors()}
          </WorldButton>
        </div>
      </div>
    </div>
  );
}
