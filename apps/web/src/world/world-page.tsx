import { useGetLatestMetricsQuery } from '@/api/metric';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { METRIC_TYPE } from '@openathlete/shared';

import { sensorHub } from './hub';
import { riderSetup } from './ride/ride-sim';
import { updateSettings, useSettings } from './settings';
import { HubScreen } from './ui/hub-screen';
import { LoadingScreen } from './ui/loading-screen';
import { PairingScreen } from './ui/pairing-screen';
import { type RideOutcome, RideScreen } from './ui/ride-screen';
import { RideSummary } from './ui/ride-summary';
import { RiderEditor } from './ui/rider-editor';
import { routeName } from './ui/route-name';
import { RoutePicker } from './ui/route-picker';
import { SettingsPanel } from './ui/settings-panel';
import {
  useIdleCamera,
  useIsland,
  useLight,
  useWorldRenderer,
} from './use-world-stage';
import { useFtp, useTodaySession, useWorldWorkout } from './use-world-workout';
import './world.css';

// Statically false in production builds: the panel and the virtual devices
// are left out of the bundle
const DevPanel = import.meta.env.DEV
  ? lazy(() => import('./dev/dev-panel'))
  : null;

/** The logo's echoes take this long to open: the loading screen waits */
const LOGO_MS = 1300;

type Phase = 'hub' | 'pairing' | 'riding' | 'summary';

const reducedMotion = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Waits for the logo's animation, once, unless motion is reduced */
function useLogoShown() {
  const [shown, setShown] = useState(reducedMotion);
  useEffect(() => {
    if (shown) return;
    const timer = setTimeout(() => setShown(true), LOGO_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  return shown;
}

/**
 * OpenAthlete World. The world is built once and drawn on one canvas behind
 * every screen: the hub and the pairing show it waiting, the ride moves
 * through it.
 */
export function WorldPage() {
  const navigate = useNavigate();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const settings = useSettings();

  /** The same island for everyone: baked once, the same on every screen */
  const { island, stage } = useIsland();
  const route = useMemo(
    () =>
      island?.routes.find((r) => r.id === settings.routeId) ??
      island?.routes.find((r) => r.id === 'island-tour') ??
      null,
    [island, settings.routeId],
  );
  const { renderer, ready } = useWorldRenderer(
    canvas,
    island,
    settings.quality,
    route,
  );
  const [routesOpen, setRoutesOpen] = useState(false);
  useLight(renderer, settings.light);
  const logoShown = useLogoShown();
  const loaded = ready && logoShown;
  const [loadingGone, setLoadingGone] = useState(false);
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => setLoadingGone(true), 500);
    return () => clearTimeout(timer);
  }, [loaded]);

  const [params, setParams] = useSearchParams();
  const eventParam = Number(params.get('event'));
  const eventId =
    Number.isInteger(eventParam) && eventParam > 0 ? eventParam : null;
  const { workout, isLoading } = useWorldWorkout(eventId);
  const todayId = useTodaySession();
  const { workout: today } = useWorldWorkout(todayId);
  const ftpW = useFtp();
  const { data: latest } = useGetLatestMetricsQuery();
  const riderMassKg = latest?.[METRIC_TYPE.WEIGHT]?.value ?? null;
  const rider = useMemo(
    () => riderSetup(riderMassKg, settings.bikeMassKg),
    [riderMassKg, settings.bikeMassKg],
  );

  // Arriving from a session goes straight to the sensors, the session pinned
  const [phase, setPhase] = useState<Phase>(() =>
    eventId !== null ? 'pairing' : 'hub',
  );
  const [outcome, setOutcome] = useState<RideOutcome | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [riderOpen, setRiderOpen] = useState(false);

  useIdleCamera(renderer, phase !== 'riding');
  useEffect(() => {
    renderer?.setLook(settings.look);
  }, [renderer, settings.look]);

  const chooseSession = (id: number | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id === null) next.delete('event');
        else next.set('event', String(id));
        return next;
      },
      { replace: true },
    );

  const start = (id: number | null) => {
    chooseSession(id);
    const { slots } = sensorHub.getSnapshot();
    const canRide =
      slots.trainer.status === 'connected' ||
      slots.power.status === 'connected';
    setPhase(canRide ? 'riding' : 'pairing');
  };

  const exit = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(getPath(['dashboard', 'calendar']), { replace: true });
  };

  const backToHub = () => {
    chooseSession(null);
    setOutcome(null);
    setPhase('hub');
  };

  return (
    <div
      ref={root}
      className="world-root dark fixed inset-0 overflow-hidden"
      data-world-phase={phase}
    >
      <title>{m.world_title()}</title>
      {/* A new canvas for a new quality: antialiasing is fixed at creation */}
      <canvas
        key={settings.quality ?? 'pending'}
        ref={canvas}
        className="absolute inset-0 size-full"
        aria-hidden
      />

      {loaded && !isLoading && route && (
        <>
          {phase === 'hub' && (
            <HubScreen
              route={route}
              todayWorkout={today}
              onRoutes={() => setRoutesOpen(true)}
              ftpW={ftpW}
              onStart={start}
              onSensors={() => setPhase('pairing')}
              onSettings={() => setSettingsOpen(true)}
              onRider={() => setRiderOpen(true)}
              onExit={exit}
            />
          )}
          {phase === 'pairing' && (
            <PairingScreen
              workout={workout}
              workoutUnavailable={
                eventId !== null && (!workout || !workout.plan.hasPower)
              }
              onRide={() => setPhase('riding')}
              onBack={backToHub}
            />
          )}
          {phase === 'riding' && (
            <RideScreen
              route={route}
              renderer={renderer}
              rider={rider}
              workout={workout}
              ftpW={ftpW}
              onSettings={() => setSettingsOpen(true)}
              onEnd={(result) => {
                setOutcome(result);
                setPhase('summary');
              }}
            />
          )}
          {phase === 'summary' && outcome && (
            <RideSummary
              outcome={outcome}
              workout={workout}
              routeName={routeName(route)}
              onDone={backToHub}
            />
          )}
        </>
      )}

      {!loadingGone && (
        <LoadingScreen stage={stage} leaving={loaded && !isLoading} />
      )}

      {island && (
        <RoutePicker
          open={routesOpen}
          onOpenChange={setRoutesOpen}
          container={root.current}
          routes={island.routes}
          selected={route?.id ?? ''}
          onSelect={(routeId) => updateSettings({ routeId })}
        />
      )}
      <SettingsPanel
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        container={root.current}
        riderMassKg={riderMassKg}
        onEditRider={() => {
          setSettingsOpen(false);
          setRiderOpen(true);
        }}
      />
      <RiderEditor
        open={riderOpen}
        onOpenChange={setRiderOpen}
        container={root.current}
      />
      {DevPanel && (
        <Suspense fallback={null}>
          <DevPanel />
        </Suspense>
      )}
    </div>
  );
}
