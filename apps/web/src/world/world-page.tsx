import { useGetLatestMetricsQuery } from '@/api/metric';
import {
  useWorldProgressQuery,
  useWorldStartMutation,
} from '@/api/world/world.hooks';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { METRIC_TYPE } from '@openathlete/shared';

import { WorldEvent, trackWorld } from './analytics';
import { sensorHub } from './hub';
import { lookItems } from './progress/shop';
import { RideRecorder } from './record/recorder';
import { type RideBackup, rideBackups } from './record/ride-backup';
import { riderSetup } from './ride/ride-sim';
import { getSettings, updateSettings, useSettings } from './settings';
import { DeviceChooserSheet } from './ui/device-chooser';
import { HubScreen } from './ui/hub-screen';
import { Notice } from './ui/kit';
import { EyeIcon } from './ui/kit/icons';
import { LoadingScreen } from './ui/loading-screen';
import { PairingScreen } from './ui/pairing-screen';
import { BadgesPanel } from './ui/progress/hub-progress';
import { WeekPanel } from './ui/progress/week-progress';
import { RideRecovery } from './ui/ride-recovery';
import { type RideOutcome, RideScreen } from './ui/ride-screen';
import { RideSummary } from './ui/ride-summary';
import { RiderEditor } from './ui/rider-editor';
import { routeName } from './ui/route-name';
import { RoutePicker } from './ui/route-picker';
import { SettingsPanel } from './ui/settings-panel';
import { useFreeOrientation, useKeepAwake } from './use-awake';
import {
  useIdleCamera,
  useIsland,
  useLight,
  useLook,
  useRoutes,
  useShowcase,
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
  /** The island's canvas, for the ride; the menu's small world's */
  const canvas = useRef<HTMLCanvasElement>(null);
  const showcaseCanvas = useRef<HTMLCanvasElement>(null);
  const settings = useSettings();
  /**
   * The 3D gave up on this device (no WebGL, its context lost, a frame
   * that threw): the visit goes on without it, the setting untouched
   */
  const [broken, setBroken] = useState(false);
  const onBroken = useCallback(() => setBroken(true), []);
  /** No 3D at all: the ride followed on a map and a profile */
  const flat = settings.quality === 'flat' || broken;

  // The routes come first and alone: the hub lists them, a ride without
  // the 3D world follows them
  const network = useRoutes();
  const routes = network?.routes ?? null;
  const route = useMemo(
    () =>
      routes?.find((r) => r.id === settings.routeId) ??
      routes?.find((r) => r.id === 'island-tour') ??
      null,
    [routes, settings.routeId],
  );
  // Arriving from a session goes straight to the sensors, the session pinned
  const [params, setParams] = useSearchParams();
  const eventParam = Number(params.get('event'));
  const eventId =
    Number.isInteger(eventParam) && eventParam > 0 ? eventParam : null;
  const [phase, setPhase] = useState<Phase>(() =>
    eventId !== null ? 'pairing' : 'hub',
  );
  // The menu shows its own small world; the island is drawn only for the
  // ride, and never without 3D. It is built behind the loading screen all
  // the same: built later, it held the menu still for a second or two
  const showcase = useShowcase(
    showcaseCanvas,
    settings.quality,
    settings.look,
    phase !== 'riding' && !flat,
    onBroken,
  );
  const { island, stage } = useIsland(settings.quality !== null && !flat);
  const [rodeOnce, setRodeOnce] = useState(false);
  useEffect(() => {
    if (phase === 'pairing' || phase === 'riding') setRodeOnce(true);
  }, [phase]);
  const { renderer } = useWorldRenderer(
    canvas,
    rodeOnce && !flat ? island : null,
    settings.quality,
    route,
    onBroken,
  );
  // A ride too slow even with the picture relieved: lighter for the next,
  // unless the rider chose the quality
  useEffect(() => {
    if (phase === 'riding' || !renderer?.struggling) return;
    const { quality, qualityChosen } = getSettings();
    if (quality === 'standard' && !qualityChosen)
      updateSettings({ quality: 'eco' });
  }, [phase, renderer]);
  const [routesOpen, setRoutesOpen] = useState(false);
  useLight(renderer, settings.light);
  useLight(showcase.stage, settings.light);
  const logoShown = useLogoShown();
  // Once loaded, loaded for good: the menu's world goes during the ride
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (
      routes !== null &&
      (flat || (showcase.ready && island !== null)) &&
      logoShown
    )
      setLoaded(true);
  }, [routes, flat, showcase.ready, island, logoShown]);
  // Off to ride in 3D (the sensors, then the ride) before the island is
  // ready: the loading screen again, until everything is loaded and drawn
  const worldPending =
    (phase === 'pairing' || phase === 'riding') && !flat && renderer === null;
  const [loadingGone, setLoadingGone] = useState(false);
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => setLoadingGone(true), 500);
    return () => clearTimeout(timer);
  }, [loaded]);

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

  const [outcome, setOutcome] = useState<RideOutcome | null>(null);
  // A ride lost with the app, offered back once World is open
  const [lost, setLost] = useState<RideBackup | null>(null);
  const [resumeFrom, setResumeFrom] = useState<RideBackup | null>(null);
  useEffect(() => {
    let live = true;
    void rideBackups.load().then((backup) => {
      if (live) setLost(backup);
    });
    return () => {
      live = false;
    };
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [riderOpen, setRiderOpen] = useState(false);
  const [badgesOpen, setBadgesOpen] = useState(false);
  const [weekOpen, setWeekOpen] = useState(false);

  // The first visit opens the wallet: the welcome Sparks, and what the
  // rider wears already theirs
  const { data: progress } = useWorldProgressQuery();
  const { mutate: startProgress } = useWorldStartMutation();
  const startAsked = useRef(false);
  useEffect(() => {
    if (!progress || progress.started || startAsked.current) return;
    startAsked.current = true;
    startProgress(lookItems(settings.look).map((item) => item.id));
  }, [progress, settings.look, startProgress]);

  // Once per visit: where World was entered from
  useEffect(() => {
    trackWorld(WorldEvent.opened, {
      entry: eventId !== null ? 'session' : 'menu',
      quality: settings.quality,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the entry only
  }, []);
  useEffect(() => {
    if (broken)
      trackWorld(WorldEvent.view_lost, { phase, quality: settings.quality });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it breaks
  }, [broken]);
  // Each ride as it starts: the route, the session, the sensors it has
  useEffect(() => {
    if (phase !== 'riding' || !route) return;
    const { slots } = sensorHub.getSnapshot();
    const on = (role: keyof typeof slots) => slots[role].status === 'connected';
    trackWorld(WorldEvent.ride_started, {
      route: route.definition.id,
      route_kind: route.definition.kind,
      with_session: workout !== null,
      resumed: resumeFrom !== null,
      view: flat ? 'flat' : '3d',
      quality: settings.quality,
      trainer: on('trainer'),
      trainer_protocol: slots.trainer.protocol,
      power: on('power'),
      cadence: on('cadence'),
      heart_rate: on('heartRate'),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- at the start only
  }, [phase]);
  const openRider = (from: string) => {
    trackWorld(WorldEvent.rider_editor_opened, { from });
    setRiderOpen(true);
  };
  const openPanel = (panel: string, open: (value: boolean) => void) => {
    trackWorld(WorldEvent.panel_opened, { panel });
    open(true);
  };

  useIdleCamera(showcase.stage, phase !== 'riding');
  // On the trainer: the screen stays on, and the phone may turn
  useKeepAwake(phase === 'pairing' || phase === 'riding');
  useFreeOrientation();
  useLook(renderer, settings.look, 'high');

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

  // Where World was entered in the history (React Router numbers its
  // entries): leaving goes back to the page before it, however many of
  // World's own (a session, the sensors) came after
  const entered = useRef<number | null>(
    (window.history.state as { idx?: number } | null)?.idx ?? null,
  );
  const exit = () => {
    const now = (window.history.state as { idx?: number } | null)?.idx;
    const from = entered.current;
    if (from !== null && from > 0 && now !== undefined)
      navigate(-(now - from + 1));
    else navigate(getPath(['dashboard', 'calendar']), { replace: true });
  };

  const backToHub = () => {
    chooseSession(null);
    setOutcome(null);
    setResumeFrom(null);
    setPhase('hub');
  };

  const resumeLost = (backup: RideBackup) => {
    trackWorld(WorldEvent.ride_recovered, { action: 'resume' });
    setLost(null);
    setResumeFrom(backup);
    updateSettings({ routeId: backup.routeId });
    start(backup.eventId);
  };

  // Straight to the summary, as if the rider had ended it there
  const saveLost = (backup: RideBackup) => {
    trackWorld(WorldEvent.ride_recovered, { action: 'save' });
    setLost(null);
    chooseSession(backup.eventId);
    const tally = backup.tally;
    setOutcome({
      record: RideRecorder.restore(
        backup.recorder,
        () => backup.recorder.pausedAt ?? backup.savedAt,
      ).finish(),
      inTargetShare:
        tally && tally.targetS > 0 ? tally.inBandS / tally.targetS : null,
      // Already credited minute by minute while it was ridden
      progress: {
        sparks: 0,
        records: [],
        badge: false,
        goals: [],
        lifetimeBefore: null,
        lifetimeAfter: null,
      },
    });
    setPhase('summary');
  };

  const discardLost = () => {
    trackWorld(WorldEvent.ride_recovered, { action: 'discard' });
    setLost(null);
    void rideBackups.clear();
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
        style={{ visibility: phase === 'riding' ? 'visible' : 'hidden' }}
        aria-hidden
      />
      {phase !== 'riding' && flat && (
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(120% 90% at 70% 20%, #17236a 0%, #0b1440 55%, #050c34 100%)',
          }}
          aria-hidden
        />
      )}
      {phase !== 'riding' && !flat && (
        <canvas
          key={`showcase-${settings.quality ?? 'pending'}`}
          ref={showcaseCanvas}
          className="absolute inset-0 size-full"
          aria-hidden
        />
      )}

      {loaded && !isLoading && route && (
        <>
          {phase === 'hub' && (
            <HubScreen
              route={route}
              todayWorkout={today}
              onRoutes={() => openPanel('routes', setRoutesOpen)}
              ftpW={ftpW}
              onStart={start}
              onSensors={() => setPhase('pairing')}
              onSettings={() => openPanel('settings', setSettingsOpen)}
              onRider={() => openRider('hub')}
              onExit={exit}
              routes={routes ?? []}
              onBadges={() => openPanel('badges', setBadgesOpen)}
              onWeek={() => openPanel('week', setWeekOpen)}
            />
          )}
          {phase === 'pairing' && !worldPending && (
            <PairingScreen
              workout={workout}
              workoutUnavailable={
                eventId !== null && (!workout || !workout.plan.hasPower)
              }
              onRide={() => setPhase('riding')}
              onBack={backToHub}
            />
          )}
          {phase === 'riding' && !worldPending && (
            <RideScreen
              route={route}
              routeId={route.definition.id}
              roads={network?.roads ?? []}
              renderer={renderer}
              flat={flat}
              onViewError={onBroken}
              rider={rider}
              workout={workout}
              ftpW={ftpW}
              riderMassKg={riderMassKg}
              eventId={workout?.eventId ?? null}
              resumeFrom={resumeFrom}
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
              routeKind={route.definition.kind}
              onShop={() => openRider('summary')}
              onDone={() => {
                // Saved or let go: nothing left to offer back
                void rideBackups.clear();
                backToHub();
              }}
            />
          )}
        </>
      )}

      {!loadingGone && (
        <LoadingScreen
          stage={loaded ? 'tyres' : stage}
          leaving={loaded && !isLoading}
        />
      )}
      {loadingGone && worldPending && (
        <LoadingScreen stage={island ? 'tyres' : stage} leaving={false} />
      )}

      {routes && (
        <RoutePicker
          open={routesOpen}
          onOpenChange={setRoutesOpen}
          container={root.current}
          routes={routes}
          selected={route?.id ?? ''}
          onSelect={(routeId) => {
            trackWorld(WorldEvent.route_selected, {
              route: routeId,
              from: 'picker',
            });
            updateSettings({ routeId });
          }}
        />
      )}
      {routes && (
        <BadgesPanel
          open={badgesOpen}
          onOpenChange={setBadgesOpen}
          container={root.current}
          routes={routes}
          onRide={(routeId) => {
            trackWorld(WorldEvent.route_selected, {
              route: routeId,
              from: 'badges',
            });
            updateSettings({ routeId });
          }}
        />
      )}
      {broken && (
        <Notice
          className="absolute top-4 left-1/2 z-30 w-[min(92vw,460px)] -translate-x-1/2"
          icon={<EyeIcon />}
          color="var(--w-mango)"
          title={m.world_3d_lost_title()}
          detail={m.world_3d_lost_detail()}
        />
      )}
      {lost &&
        loaded &&
        !isLoading &&
        (phase === 'hub' || phase === 'pairing') && (
          <RideRecovery
            backup={lost}
            route={routes?.find((r) => r.id === lost.routeId) ?? null}
            container={root.current}
            onResume={() => resumeLost(lost)}
            onSave={() => saveLost(lost)}
            onDiscard={discardLost}
          />
        )}
      <WeekPanel
        open={weekOpen}
        onOpenChange={setWeekOpen}
        container={root.current}
      />
      <DeviceChooserSheet container={root.current} />
      <SettingsPanel
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        container={root.current}
        riderMassKg={riderMassKg}
        onEditRider={() => {
          setSettingsOpen(false);
          openRider('settings');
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
