import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { Pause, Play, Square } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { sensorHub, useHub } from '../hub';
import type { RiderSetup } from '../physics/cycling-model';
import { type RideRecord, RideRecorder } from '../record/recorder';
import { type RideState, advanceRide, initialRide } from '../ride/ride-sim';
import { TrainerDirector } from '../ride/trainer-director';
import { type Route, routeLength, wrapDistance } from '../route/route';
import type { WorldData } from '../scene/world-data';
import { WorldRenderer } from '../scene/world-renderer';
import type { ErgPlan } from '../workout/erg-plan';
import {
  type ErgSessionState,
  adjustBias,
  advanceSession,
  initialSession,
  previousInterval,
  skipInterval,
  targetPower,
} from '../workout/erg-session';
import { formatClock, formatGrade, formatKm, formatKmh } from './format';
import { WorkoutPanel } from './workout-panel';

/** HUD refreshes, Hz: the numbers need not move at the frame rate */
const HUD_HZ = 10;

function Metric({
  label,
  value,
  unit,
  size = 'md',
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  size?: 'md' | 'lg';
}) {
  return (
    <div className="flex flex-col items-center leading-none">
      <span
        className={
          size === 'lg'
            ? 'font-mono text-5xl font-semibold tabular-nums'
            : 'font-mono text-2xl tabular-nums'
        }
      >
        {value}
        {unit && <span className="ml-1 text-sm text-white/60">{unit}</span>}
      </span>
      <span className="mt-1 text-[0.65rem] tracking-widest text-white/50 uppercase">
        {label}
      </span>
    </div>
  );
}

function Profile({ route, distanceM }: { route: Route; distanceM: number }) {
  const { path, min, max } = useMemo(() => {
    const elevations = route.points.map((p) => p.elevationM);
    const lo = Math.min(...elevations);
    const hi = Math.max(...elevations);
    const length = routeLength(route);
    const y = (e: number) => 40 - ((e - lo) / Math.max(1, hi - lo)) * 36;
    const d = route.points
      .map(
        (p, i) =>
          `${i ? 'L' : 'M'}${(p.distanceM / length) * 1000},${y(p.elevationM)}`,
      )
      .join(' ');
    return { path: `${d} L1000,42 L0,42 Z`, min: lo, max: hi };
  }, [route]);
  const x = (wrapDistance(route, distanceM) / routeLength(route)) * 1000;
  return (
    <svg
      viewBox="0 0 1000 42"
      preserveAspectRatio="none"
      className="h-16 w-full"
      aria-hidden
      data-min={min}
      data-max={max}
    >
      <path d={path} className="fill-white/15" />
      <line
        x1={x}
        x2={x}
        y1={0}
        y2={42}
        className="stroke-emerald-300"
        strokeWidth={3}
      />
    </svg>
  );
}

/**
 * The ride: the physics turns the watts into speed along the route, and the
 * route's grade goes back to the trainer. Until the 3D world comes, the
 * elevation profile stands in for it.
 */
export function RideScreen({
  route,
  world,
  rider,
  workout,
  onEnd,
}: {
  route: Route;
  /** The 3D world around the route; drawn behind the HUD */
  world: WorldData;
  rider: RiderSetup;
  /** A structured session to ride in ERG; none for a free ride */
  workout: { name: string; plan: ErgPlan } | null;
  onEnd: (record: RideRecord) => void;
}) {
  const { metrics, control } = useHub();
  const ride = useRef<RideState>(initialRide());
  const recorder = useRef(new RideRecorder());
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<WorldRenderer | null>(null);
  const paused = useRef(false);
  const [hud, setHud] = useState<RideState>(ride.current);
  const [isPaused, setPaused] = useState(false);
  const plan = workout?.plan ?? null;
  const session = useRef<ErgSessionState | null>(
    plan ? initialSession(plan) : null,
  );
  /** Set when the rider changed the session: send its target now */
  const sendNow = useRef(false);
  const [sessionHud, setSessionHud] = useState(session.current);

  const updateSession = (
    change: (plan: ErgPlan, state: ErgSessionState) => ErgSessionState,
  ) => {
    if (!plan || !session.current) return;
    const index = session.current.index;
    session.current = change(plan, session.current);
    if (session.current.index !== index)
      recorder.current.lap(plan.intervals[session.current.index]?.name ?? null);
    sendNow.current = true;
    setSessionHud(session.current);
  };

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let renderer: WorldRenderer;
    try {
      renderer = new WorldRenderer(element, world);
    } catch {
      // No WebGL: the ride goes on over the plain background
      return;
    }
    view.current = renderer;
    const resize = () =>
      renderer.setSize(element.clientWidth, element.clientHeight);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
      observer.disconnect();
      view.current = null;
      renderer.dispose();
    };
  }, [world]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    let sinceHud = 0;
    const director = new TrainerDirector(rider);
    const loop = (now: number) => {
      // A hidden tab stops the frames: never integrate a long gap at once
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (!paused.current) {
        const live = sensorHub.metrics();
        const power = live.powerW ?? 0;
        const before = ride.current.distanceM;
        ride.current = advanceRide(ride.current, route, rider, power, dt);
        if (plan && session.current) {
          const index = session.current.index;
          session.current = advanceSession(
            plan,
            session.current,
            dt,
            ride.current.distanceM - before,
          );
          // Each interval is a lap of the activity
          if (session.current.index !== index)
            recorder.current.lap(
              plan.intervals[session.current.index]?.name ?? null,
            );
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
      view.current?.frame(paused.current ? 0 : dt, {
        distanceM: ride.current.distanceM,
        speedMs: paused.current ? 0 : ride.current.speedMs,
        cadenceRpm: paused.current ? 0 : (sensorHub.metrics().cadenceRpm ?? 0),
        grade: ride.current.grade,
      });
      sinceHud += dt;
      if (sinceHud >= 1 / HUD_HZ) {
        sinceHud = 0;
        setHud(ride.current);
        setSessionHud(session.current);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [route, rider, plan]);

  const togglePause = () => {
    paused.current = !paused.current;
    if (paused.current) recorder.current.pause();
    else recorder.current.resume();
    setPaused(paused.current);
  };

  // Closing the tab mid-ride would lose it: the browser asks first
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' && event.target === document.body) {
        event.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[linear-gradient(to_bottom,var(--world-sky),var(--world-horizon))] text-white select-none">
      <canvas
        ref={canvas}
        className="absolute inset-0 h-full w-full"
        aria-hidden
      />
      <div className="relative z-10 flex items-start justify-between gap-4 p-4 pt-[calc(var(--safe-top)+1rem)]">
        <div className="flex gap-6 rounded-xl bg-black/30 px-4 py-3 backdrop-blur">
          <Metric
            label={m.world_hud_time()}
            value={formatClock(hud.elapsedS)}
          />
          <Metric
            label={m.world_hud_distance()}
            value={formatKm(hud.distanceM)}
            unit="km"
          />
        </div>
        <div className="rounded-xl bg-black/30 px-6 py-3 backdrop-blur">
          <Metric
            label={m.world_hud_power()}
            value={metrics.powerW ?? '–'}
            unit="W"
            size="lg"
          />
        </div>
        <div className="flex gap-6 rounded-xl bg-black/30 px-4 py-3 backdrop-blur">
          <Metric
            label={m.world_hud_speed()}
            value={formatKmh(hud.speedMs)}
            unit="km/h"
          />
          <Metric
            label={m.world_hud_cadence()}
            value={
              metrics.cadenceRpm !== null ? Math.round(metrics.cadenceRpm) : '–'
            }
            unit="rpm"
          />
          <Metric
            label={m.world_hud_heart_rate()}
            value={metrics.heartRateBpm ?? '–'}
            unit="bpm"
          />
        </div>
      </div>

      {workout && plan && sessionHud && (
        <div className="absolute top-[calc(var(--safe-top)+7rem)] left-4 z-10">
          <WorkoutPanel
            name={workout.name}
            plan={plan}
            state={sessionHud}
            powerW={metrics.powerW}
            erg={!!control?.erg}
            onSkip={() => updateSession(skipInterval)}
            onPrevious={() => updateSession(previousInterval)}
            onBias={(delta) =>
              updateSession((_, state) => adjustBias(state, delta))
            }
          />
        </div>
      )}

      <div className="relative z-10 flex flex-1 items-start justify-center">
        <span className="rounded-full bg-black/30 px-3 py-0.5 font-mono text-base tabular-nums backdrop-blur">
          {m.world_hud_grade()} {formatGrade(hud.grade)}
        </span>
      </div>

      {isPaused && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 text-3xl font-semibold backdrop-blur-sm">
          {m.world_paused()}
        </div>
      )}

      <div className="relative z-10 flex items-end gap-3 p-4 pb-[calc(var(--safe-bottom)+1rem)]">
        <div className="flex-1">
          <Profile route={route} distanceM={hud.distanceM} />
        </div>
        <Button
          type="button"
          size="icon"
          variant="secondary"
          aria-label={isPaused ? m.world_resume() : m.world_pause()}
          onClick={togglePause}
        >
          {isPaused ? <Play /> : <Pause />}
        </Button>
        <Button
          type="button"
          size="icon"
          variant="secondary"
          aria-label={m.world_end_ride()}
          onClick={() => onEnd(recorder.current.finish())}
        >
          <Square />
        </Button>
        {control === null && (
          <span className="sr-only">{m.world_trainer_read_only()}</span>
        )}
      </div>
    </div>
  );
}
