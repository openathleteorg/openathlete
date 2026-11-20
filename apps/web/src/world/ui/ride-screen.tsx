import { stepTypeLabel } from '@/components/session-builder/step-type-label';
import { m } from '@/paraglide/messages';
import { useEffect, useRef, useState } from 'react';

import { Ambience } from '../ambience';
import type { SensorSlot } from '../devices/sensor-hub';
import { sensorHub, useHub } from '../hub';
import type { RiderSetup } from '../physics/cycling-model';
import { type RideRecord, RideRecorder } from '../record/recorder';
import { type RideState, advanceRide, initialRide } from '../ride/ride-sim';
import { RollingAverage, TargetTally } from '../ride/ride-stats';
import { TrainerDirector } from '../ride/trainer-director';
import type { Route } from '../route/route';
import type { WorldView } from '../scene/world-view';
import { getSettings, updateSettings, useSettings } from '../settings';
import { playBlockDone, playCountdown } from '../sounds';
import type { ErgPlan } from '../workout/erg-plan';
import {
  type ErgSessionState,
  adjustBias,
  advanceSession,
  currentInterval,
  initialSession,
  previousInterval,
  skipInterval,
  targetBand,
  targetPower,
  timeLeft,
} from '../workout/erg-session';
import { FlatRideView } from './flat-ride-view';
import { formatClock, formatGrade, formatKm, formatKmh } from './format';
import { Countdown } from './hud/countdown';
import { MetricsPanel } from './hud/metrics';
import { MomentStack } from './hud/moments';
import { PowerRing } from './hud/power-ring';
import { RouteProfile } from './hud/route-profile';
import { SessionCard } from './hud/session-card';
import { useMoments } from './hud/use-moments';
import { Chip, IconTile, WorldButton } from './kit';
import {
  CheckIcon,
  GearIcon,
  PauseIcon,
  PlayIcon,
  PlugIcon,
} from './kit/icons';

/** HUD refreshes, Hz: the numbers need not move at the frame rate */
const HUD_HZ = 10;
/** s before a block when the countdown starts */
const COUNTDOWN_S = 3;
/** A block shorter than this ends without a moment */
const MOMENT_MIN_S = 20;

export interface RideOutcome {
  record: RideRecord;
  /** Time on target over the session; null for a free ride */
  inTargetShare: number | null;
}

interface HudState {
  ride: RideState;
  power3sW: number | null;
  session: ErgSessionState | null;
  band: [number, number] | null;
}

/** Keys the HUD answers, unless the rider is typing or in a dialog */
function isForTheHud(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target || event.altKey || event.ctrlKey || event.metaKey) return false;
  if (target.closest('[role="dialog"]')) return false;
  return !target.matches('input, textarea, select, [contenteditable="true"]');
}

/**
 * The ride: the physics turns the watts into speed along the route, the
 * route's grade goes back to the trainer, and the HUD sits over the world,
 * leaving its centre free.
 */
export function RideScreen({
  route,
  renderer,
  flat = false,
  rider,
  workout,
  ftpW,
  onSettings,
  onEnd,
}: {
  route: Route;
  /** Draws the world; null without WebGL, the HUD goes on alone */
  renderer: WorldView | null;
  /** No 3D: the road ahead and the map drawn flat behind the HUD */
  flat?: boolean;
  rider: RiderSetup;
  /** A structured session to ride in ERG; none for a free ride */
  workout: { name: string; plan: ErgPlan } | null;
  ftpW: number | null;
  onSettings: () => void;
  onEnd: (outcome: RideOutcome) => void;
}) {
  const { metrics, control, slots } = useHub();
  const { minimalHud } = useSettings();
  const plan = workout?.plan ?? null;

  const ride = useRef<RideState>(initialRide());
  const recorder = useRef(new RideRecorder());
  const power3s = useRef(new RollingAverage(3));
  const sessionTally = useRef(new TargetTally());
  const intervalTally = useRef(new TargetTally());
  const session = useRef<ErgSessionState | null>(
    plan ? initialSession(plan) : null,
  );
  const paused = useRef(false);
  /** Set when the rider changed the session: send its target now */
  const sendNow = useRef(false);
  const rendererRef = useRef(renderer);
  rendererRef.current = renderer;

  const [hud, setHud] = useState<HudState>(() => ({
    ride: ride.current,
    power3sW: null,
    session: session.current,
    band: null,
  }));
  const [isPaused, setPaused] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const { moments, show } = useMoments();
  const showRef = useRef(show);
  showRef.current = show;

  /** The interval just left: a moment for it, a lap in the activity */
  const closeInterval = (from: number, completed: boolean) => {
    if (!plan || !session.current) return;
    const left = plan.intervals[from];
    const tally = intervalTally.current;
    intervalTally.current = new TargetTally();
    recorder.current.lap(plan.intervals[session.current.index]?.name ?? null);
    if (!completed || !left || left.target.kind !== 'power') return;
    if (tally.targetS < MOMENT_MIN_S) return;
    const name = left.name || stepTypeLabel(left.stepType);
    const share = tally.inBandShare;
    playBlockDone();
    showRef.current({
      icon: <CheckIcon />,
      color: 'var(--w-mint)',
      title: left.repeat
        ? m.world_moment_block_done_repeat({
            name,
            index: left.repeat.index,
            count: left.repeat.count,
          })
        : m.world_moment_block_done({ name }),
      detail: m.world_moment_block_detail({
        watts: tally.meanPowerW ?? 0,
        percent: Math.round((share ?? 0) * 100),
      }),
    });
  };
  const closeRef = useRef(closeInterval);
  closeRef.current = closeInterval;

  const updateSession = (
    change: (plan: ErgPlan, state: ErgSessionState) => ErgSessionState,
  ) => {
    if (!plan || !session.current) return;
    const index = session.current.index;
    session.current = change(plan, session.current);
    if (session.current.index !== index) closeInterval(index, false);
    sendNow.current = true;
    setHud((state) => ({
      ...state,
      session: session.current,
      band: plan && session.current ? targetBand(plan, session.current) : null,
    }));
  };

  // The ride's ambience: wind, tyres, cicadas, birds, the crowd
  const ambience = useRef<Ambience | null>(null);
  useEffect(() => {
    const sound = new Ambience();
    ambience.current = sound;
    return () => {
      sound.dispose();
      ambience.current = null;
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    let sinceHud = Infinity;
    const director = new TrainerDirector(
      rider,
      () => getSettings().trainerDifficulty,
    );
    const loop = (now: number) => {
      // A hidden tab stops the frames: never integrate a long gap at once
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const live = sensorHub.metrics();
      if (!paused.current) {
        const power = live.powerW ?? 0;
        const before = ride.current.distanceM;
        ride.current = advanceRide(ride.current, route, rider, power, dt);
        power3s.current.push(dt, power);
        let band: [number, number] | null = null;
        if (plan && session.current) {
          band = targetBand(plan, session.current);
          sessionTally.current.add(dt, live.powerW, band);
          intervalTally.current.add(dt, live.powerW, band);
          const index = session.current.index;
          session.current = advanceSession(
            plan,
            session.current,
            dt,
            ride.current.distanceM - before,
          );
          // Each interval is a lap of the activity
          if (session.current.index !== index) closeRef.current(index, true);
        }
        recorder.current.update(ride.current.elapsedS, {
          powerW: live.powerW,
          cadenceRpm: live.cadenceRpm,
          heartRateBpm: live.heartRateBpm,
          speedMs: ride.current.speedMs,
          distanceM: ride.current.distanceM,
          altitudeM: ride.current.elevationM,
        });
        director.update(sensorHub.getSnapshot().control, {
          dtS: dt,
          targetW:
            plan && session.current ? targetPower(plan, session.current) : null,
          intervalIndex: session.current?.index ?? -1,
          urgent: sendNow.current,
          grade: ride.current.grade,
          elevationM: ride.current.elevationM,
        });
        sendNow.current = false;
      }
      rendererRef.current?.frame(paused.current ? 0 : dt, {
        distanceM: ride.current.distanceM,
        speedMs: paused.current ? 0 : ride.current.speedMs,
        cadenceRpm: paused.current ? 0 : (live.cadenceRpm ?? 0),
        grade: ride.current.grade,
      });
      if (paused.current) ambience.current?.hush();
      else if (rendererRef.current)
        ambience.current?.update(
          dt,
          ride.current.speedMs,
          rendererRef.current.surroundings(),
        );
      sinceHud += dt;
      if (sinceHud >= 1 / HUD_HZ) {
        sinceHud = 0;
        setHud({
          ride: ride.current,
          power3sW: live.powerW === null ? null : power3s.current.value,
          session: session.current,
          band:
            plan && session.current ? targetBand(plan, session.current) : null,
        });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [route, rider, plan]);

  const setPause = (value: boolean) => {
    if (paused.current === value) return;
    paused.current = value;
    if (value) recorder.current.pause();
    else recorder.current.resume();
    setPaused(value);
    if (!value) setConfirmEnd(false);
  };

  const end = () =>
    onEnd({
      record: recorder.current.finish(),
      inTargetShare: plan ? sessionTally.current.inBandShare : null,
    });

  // Closing the tab mid-ride would lose it: the browser asks first
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if (!isForTheHud(event)) return;
    const act = (action: () => void) => {
      event.preventDefault();
      action();
    };
    switch (event.key) {
      case ' ':
        // A focused button takes Space itself
        if ((event.target as HTMLElement).closest('button')) return;
        return act(() => setPause(!paused.current));
      case 'ArrowUp':
        return act(() => updateSession((_, s) => adjustBias(s, 0.05)));
      case 'ArrowDown':
        return act(() => updateSession((_, s) => adjustBias(s, -0.05)));
      case 'ArrowRight':
        return act(() => updateSession(skipInterval));
      case 'ArrowLeft':
        return act(() => updateSession(previousInterval));
      case 'h':
      case 'H':
        return act(() =>
          updateSettings({ minimalHud: !getSettings().minimalHud }),
        );
      case 'Escape':
        return act(() => {
          setPause(true);
          setConfirmEnd(true);
        });
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A sensor lost and found again: the rider hears of it
  const lastTrainer = useRef<SensorSlot['status']>(slots.trainer.status);
  useEffect(() => {
    const status = slots.trainer.status;
    if (lastTrainer.current === 'reconnecting' && status === 'connected')
      show({
        icon: <PlugIcon />,
        color: 'var(--w-mango)',
        title: m.world_moment_trainer_back(),
        detail: [
          slots.trainer.name,
          plan ? m.world_moment_session_resumes() : null,
        ]
          .filter(Boolean)
          .join(' · '),
      });
    lastTrainer.current = status;
  }, [slots.trainer.status, slots.trainer.name, plan, show]);

  // The countdown to the next block, with a beep a second
  const state = hud.session;
  const left = plan && state && !isPaused ? timeLeft(plan, state) : null;
  const next = plan && state ? plan.intervals[state.index + 1] : undefined;
  const count =
    left !== null && next && left > 0 && left <= COUNTDOWN_S
      ? Math.ceil(left)
      : null;
  useEffect(() => {
    if (count !== null) playCountdown(count === 1);
  }, [count]);

  const interval = plan && state ? currentInterval(plan, state) : null;
  const ergActive = !!control?.erg && hud.band !== null;
  const reconnecting = slots.trainer.status === 'reconnecting';
  const mode = ergActive
    ? m.world_mode_erg()
    : control?.simulation
      ? `${m.world_mode_sim()} · ${formatGrade(hud.ride.grade)}`
      : m.world_mode_free();
  const climbing = hud.ride.grade >= 0;

  const nextLabel =
    next?.target.kind === 'power'
      ? m.world_countdown_next({
          duration:
            next.end.type === 'time' ? formatClock(next.end.seconds) : '',
          watts: Math.round(next.target.startW * (1 + (state?.bias ?? 0))),
        })
      : m.world_countdown_next_free();

  return (
    <>
      {flat && <FlatRideView route={route} distanceM={hud.ride.distanceM} />}
      <div className="w-hud">
        <h1 className="sr-only">{workout?.name ?? m.world_free_ride()}</h1>

        {minimalHud ? (
          <>
            <MetricsPanel
              className="absolute top-[calc(var(--safe-top)+2.4vh)] left-1/2 -translate-x-1/2"
              metrics={[
                {
                  label: m.world_hud_power(),
                  value: hud.power3sW ?? '–',
                  unit: 'W',
                },
                {
                  label: m.world_hud_speed(),
                  value: formatKmh(hud.ride.speedMs),
                  unit: 'km/h',
                },
              ]}
            />
            <Chip
              tone={ergActive ? 'mint' : 'sky'}
              dot
              className="absolute bottom-[calc(var(--safe-bottom)+2.4vh)] left-[2.4vw] bg-[var(--w-panel)]"
            >
              {mode}
            </Chip>
          </>
        ) : (
          <>
            <div className="flex items-start justify-between gap-[1em]">
              <MetricsPanel
                metrics={[
                  {
                    label: m.world_hud_time(),
                    value: formatClock(hud.ride.elapsedS),
                  },
                  {
                    label: m.world_hud_distance(),
                    value: formatKm(hud.ride.distanceM, 1),
                    unit: 'km',
                  },
                ]}
              />
              <MetricsPanel
                metrics={[
                  {
                    label: m.world_hud_speed(),
                    value: formatKmh(hud.ride.speedMs),
                    unit: 'km/h',
                  },
                  {
                    label: m.world_hud_cadence(),
                    value:
                      metrics.cadenceRpm !== null
                        ? Math.round(metrics.cadenceRpm)
                        : '–',
                    unit: 'rpm',
                  },
                  {
                    label: m.world_hud_heart_rate(),
                    value: metrics.heartRateBpm ?? '–',
                    unit: 'bpm',
                    tone: 'var(--w-rose)',
                  },
                ]}
              />
            </div>

            <div className="absolute top-[calc(var(--safe-top)+1.6vh)] left-1/2 grid -translate-x-1/2 justify-items-center gap-[0.6em]">
              <PowerRing powerW={hud.power3sW} band={hud.band} ftpW={ftpW} />
              {reconnecting && (
                <Chip tone="mango" dot className="bg-[var(--w-panel)]">
                  {m.world_reconnecting()}
                </Chip>
              )}
            </div>

            <div className="mt-[1.4em] flex items-start justify-between gap-[1em]">
              <div>
                {workout && plan && state && (
                  <SessionCard
                    name={workout.name}
                    plan={plan}
                    state={state}
                    ftpW={ftpW}
                    erg={!!control?.erg}
                    onSkip={() => updateSession(skipInterval)}
                    onPrevious={() => updateSession(previousInterval)}
                    onBias={(delta) =>
                      updateSession((_, s) => adjustBias(s, delta))
                    }
                  />
                )}
              </div>
              <div className="grid justify-items-end gap-[0.8em]">
                <Chip
                  tone="panel"
                  className="w-display px-[0.9em] py-[0.5em] text-[1.05em]"
                  aria-label={`${m.world_hud_grade()} ${climbing ? '' : '−'}${formatGrade(hud.ride.grade)}`}
                >
                  <span aria-hidden>{climbing ? '▲' : '▼'}</span>
                  {formatGrade(hud.ride.grade)}
                </Chip>
                <MomentStack moments={moments} />
              </div>
            </div>

            <div className="absolute right-[2.4vw] bottom-[calc(var(--safe-bottom)+2.4vh)] left-[2.4vw] flex items-end gap-[0.8em]">
              <div className="min-w-0 flex-1">
                <RouteProfile route={route} distanceM={hud.ride.distanceM} />
              </div>
            </div>
          </>
        )}

        <div
          className={
            minimalHud
              ? 'absolute right-[2.4vw] bottom-[calc(var(--safe-bottom)+2.4vh)] flex gap-[0.5em]'
              : 'absolute right-[2.4vw] bottom-[calc(var(--safe-bottom)+2.4vh+6.4em)] flex gap-[0.5em]'
          }
        >
          <WorldButton
            variant="panel"
            size="sm"
            icon
            aria-label={isPaused ? m.world_resume() : m.world_pause()}
            aria-keyshortcuts="Space"
            onClick={() => setPause(!isPaused)}
          >
            {isPaused ? <PlayIcon /> : <PauseIcon />}
          </WorldButton>
        </div>

        {count !== null && interval && !minimalHud && (
          <Countdown seconds={count} next={nextLabel} />
        )}

        {isPaused && (
          <div className="pointer-events-auto absolute inset-0 grid place-items-center bg-[rgb(5_12_52/0.45)] p-6">
            <div
              className="w-panel grid w-[min(26em,100%)] gap-[1.2em] p-[1.4em]"
              role="group"
              aria-labelledby="world-paused"
            >
              {confirmEnd ? (
                <>
                  <div>
                    <h2
                      id="world-paused"
                      className="w-display text-[1.6em] font-bold"
                    >
                      {m.world_end_confirm_title()}
                    </h2>
                    <p className="mt-[0.3em] text-[0.95em] text-[var(--w-text-soft)]">
                      {m.world_end_confirm_detail()}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-[0.6em]">
                    <WorldButton variant="danger" onClick={end} autoFocus>
                      {m.world_end_ride()}
                    </WorldButton>
                    <WorldButton
                      variant="secondary"
                      onClick={() => setPause(false)}
                    >
                      {m.world_keep_riding()}
                    </WorldButton>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-[0.9em]">
                    <IconTile color="#fff" size="sm">
                      <PauseIcon />
                    </IconTile>
                    <div className="min-w-0 flex-1">
                      <h2
                        id="world-paused"
                        className="w-display text-[1.25em] font-semibold"
                      >
                        {m.world_paused()}
                      </h2>
                      <p className="text-[0.85em] text-[var(--w-mute)]">
                        {plan
                          ? m.world_paused_detail_session()
                          : m.world_paused_detail()}
                      </p>
                    </div>
                    <WorldButton
                      variant="secondary"
                      size="sm"
                      icon
                      aria-label={m.world_settings()}
                      onClick={onSettings}
                    >
                      <GearIcon />
                    </WorldButton>
                  </div>
                  <div className="flex flex-wrap gap-[0.6em]">
                    <WorldButton onClick={() => setPause(false)} autoFocus>
                      <PlayIcon />
                      {m.world_resume()}
                    </WorldButton>
                    <WorldButton
                      variant="danger"
                      onClick={() => setConfirmEnd(true)}
                    >
                      {m.world_end_ride()}
                    </WorldButton>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
