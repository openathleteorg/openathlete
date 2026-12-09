import { stepTypeLabel } from '@/components/session-builder/step-type-label';
import { m } from '@/paraglide/messages';
import { reportError } from '@/utils/error-monitoring';
import { useEffect, useRef, useState } from 'react';

import { Ambience } from '../ambience';
import { WorldEvent, trackWorld } from '../analytics';
import type { SensorSlot } from '../devices/sensor-hub';
import { sensorHub, useHub } from '../hub';
import { islandToLatLon, placeOnRoute } from '../island/geo';
import type { RoadLine } from '../island/island-data';
import type { GateView } from '../island/render/workout-gates';
import type { IslandRoute } from '../island/routes';
import { WorldNet } from '../net/world-net';
import type { RiderSetup } from '../physics/cycling-model';
import { type RideRecord, RideRecorder } from '../record/recorder';
import { type RideBackup, rideBackups } from '../record/ride-backup';
import { summarize } from '../record/summary';
import { GEAR_COUNT, NEUTRAL_GEAR, clampGear } from '../ride/gears';
import { type RideState, advanceRide, initialRide } from '../ride/ride-sim';
import { RollingAverage, TargetTally } from '../ride/ride-stats';
import { Traffic } from '../ride/traffic';
import { TrainerDirector } from '../ride/trainer-director';
import { routeLength } from '../route/route';
import type { WorldView } from '../scene/world-view';
import { getSettings, updateSettings, useSettings } from '../settings';
import { playBlockDone, playCountdown, playShift } from '../sounds';
import type { ErgInterval, ErgPlan } from '../workout/erg-plan';
import {
  type ErgSessionState,
  adjustBias,
  advanceSession,
  currentGoal,
  currentInterval,
  initialSession,
  previousInterval,
  skipInterval,
  targetBand,
  targetPower,
  timeLeft,
} from '../workout/erg-session';
import { type Gate, projectGates } from '../workout/gates';
import { powerZone } from '../workout/zones';
import { FlatRideView } from './flat-ride-view';
import { formatClock, formatGrade, formatKm, formatKmh } from './format';
import { Countdown } from './hud/countdown';
import { goalLabel } from './hud/goal-label';
import { MetricsPanel } from './hud/metrics';
import { MiniMap } from './hud/mini-map';
import { MomentStack } from './hud/moments';
import { PowerGraph } from './hud/power-graph';
import { PowerRing } from './hud/power-ring';
import { RouteProfile } from './hud/route-profile';
import { SessionCard } from './hud/session-card';
import { useMoments } from './hud/use-moments';
import { Chip, IconTile, WorldButton } from './kit';
import {
  CheckIcon,
  GearIcon,
  MinusIcon,
  PauseIcon,
  PlayIcon,
  PlugIcon,
  PlusIcon,
} from './kit/icons';
import {
  BadgeCelebration,
  GoalToast,
  LevelUpCelebration,
} from './progress/celebrations';
import { SegmentPanel, SegmentResult } from './progress/segment-panel';
import { SparksTicker } from './progress/spark';
import {
  type RideProgressSummary,
  useRideProgress,
} from './progress/use-ride-progress';
import { routeName } from './route-name';

/** HUD refreshes, Hz: the numbers need not move at the frame rate */
const HUD_HZ = 10;
/** s before a block when the countdown starts */
const COUNTDOWN_S = 3;
/** ms between two backups of the ride under way */
const BACKUP_EVERY_MS = 15_000;
/** A block shorter than this ends without a moment */
const MOMENT_MIN_S = 20;

export interface RideOutcome {
  record: RideRecord;
  /** Time on target over the session; null for a free ride */
  inTargetShare: number | null;
  /** The Sparks, records and badge the ride earned */
  progress: RideProgressSummary;
}

interface HudState {
  ride: RideState;
  powerShownW: number | null;
  avgPowerW: number | null;
  session: ErgSessionState | null;
  band: [number, number] | null;
  /** The share of drag the riders ahead take away, 0 to 0.35 */
  draft: number;
  /** Real riders on the route */
  others: number;
  /** The segment ahead or under way, the Sparks */
  progress: ReturnType<ReturnType<typeof useRideProgress>['view']>;
}

/** The zones' colours, as the World's tokens (--w-z1 to --w-z7) */
const ZONE_HEX = [
  '#9aa4d6',
  '#6ec1fc',
  '#4cffa9',
  '#ffd166',
  '#ff8c5c',
  '#d078f7',
  '#8b5cff',
] as const;

/** A step's power and length, as a gate writes it */
function gateLabel(interval: ErgInterval, bias: number, ftpW: number | null) {
  const length =
    interval.end.type === 'time'
      ? formatClock(interval.end.seconds)
      : interval.end.type === 'distance'
        ? `${formatKm(interval.end.meters, interval.end.meters < 1000 ? 2 : 1)} km`
        : null;
  if (interval.target.kind !== 'power')
    return [m.world_mode_free(), length].filter(Boolean).join(' · ');
  const watts = Math.round(
    ((interval.target.startW + interval.target.endW) / 2) * (1 + bias),
  );
  const zone = ftpW ? `Z${powerZone(watts, ftpW)}` : null;
  return [zone, `${watts} W`, length].filter(Boolean).join(' · ');
}

function gateViews(
  gates: Gate[],
  bias: number,
  ftpW: number | null,
  plan: ErgPlan,
): GateView[] {
  // Without an FTP, the colours of the session's own effort: its hardest
  // step about threshold and a half
  let hardest = 0;
  for (const interval of plan.intervals)
    if (interval.target.kind === 'power')
      hardest = Math.max(hardest, interval.target.startW, interval.target.endW);
  const scale = ftpW ?? (hardest > 0 ? hardest / 1.25 : null);
  return gates.map((gate) => {
    const target = gate.interval.target;
    const watts =
      target.kind === 'power'
        ? ((target.startW + target.endW) / 2) * (1 + bias)
        : null;
    return {
      key: gate.index,
      distanceM: gate.distanceM,
      colour:
        watts !== null && scale
          ? ZONE_HEX[powerZone(watts, scale) - 1]
          : '#6ec1fc',
      label: gateLabel(gate.interval, bias, ftpW),
    };
  });
}

/**
 * How much the riders ahead shelter the player: a thin bar under the
 * power, fuller the closer in the wheel, gone out of it. The most there
 * is (35 %, a line of riders) fills it
 */
function DraftBar({ draft }: { draft: number }) {
  const shown = draft > 0.01;
  const fill = Math.min(1, draft / 0.35);
  return (
    <div
      className="flex items-center gap-[0.45em] transition-opacity duration-500"
      style={{ opacity: shown ? 1 : 0 }}
      role="meter"
      aria-label={m.world_hud_draft({ percent: Math.round(draft * 100) })}
      aria-valuemin={0}
      aria-valuemax={35}
      aria-valuenow={Math.round(draft * 100)}
      aria-hidden={!shown}
    >
      {/* Three lines of air, the draft's sign */}
      <svg viewBox="0 0 16 12" className="w-[1em] text-[#4cffa9]" aria-hidden>
        <path
          d="M1 3h9M1 6h13M1 9h7"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </svg>
      <div className="h-[0.38em] w-[6.5em] overflow-hidden rounded-full bg-[rgb(238_242_255/0.18)] shadow-[0_0_0_1px_rgb(5_12_52/0.35)]">
        <div
          className="h-full rounded-full bg-[#4cffa9] shadow-[0_0_0.6em_#4cffa9] transition-[width] duration-300 ease-out"
          style={{ width: `${fill * 100}%` }}
        />
      </div>
    </div>
  );
}

/**
 * The virtual gears: the gear's number on a little cog, a notch scale of
 * all of them, buttons either side. The number pops on each shift
 */
function GearShifter({
  gear,
  onShift,
}: {
  gear: number;
  onShift: (delta: number) => void;
}) {
  return (
    <div
      className="w-panel pointer-events-auto flex items-center gap-[0.5em] rounded-full p-[0.3em]"
      role="group"
      aria-label={m.world_gears()}
    >
      <WorldButton
        variant="panel"
        size="sm"
        icon
        aria-label={m.world_gear_down()}
        aria-keyshortcuts="Minus"
        disabled={gear <= 1}
        onClick={() => onShift(-1)}
      >
        <MinusIcon />
      </WorldButton>
      <div className="grid justify-items-center px-[0.2em]">
        <span
          key={gear}
          className="w-display w-gear-pop text-[1.35em] leading-none font-bold tabular-nums"
          aria-live="polite"
        >
          {gear}
        </span>
        {/* Every gear a notch, the ones engaged lit */}
        <span
          className="mt-[0.3em] flex h-[0.45em] items-end gap-[1.5px]"
          aria-hidden
        >
          {Array.from({ length: GEAR_COUNT }, (_, i) => (
            <span
              key={i}
              className="w-[2px] rounded-full transition-colors duration-200"
              style={{
                height: `${35 + (i / (GEAR_COUNT - 1)) * 65}%`,
                background: i < gear ? '#4cffa9' : 'rgb(238 242 255 / 0.22)',
              }}
            />
          ))}
        </span>
        <span className="mt-[0.15em] text-[0.55em] font-semibold tracking-[0.12em] text-[var(--w-mute)] uppercase">
          {m.world_gear()}
        </span>
      </div>
      <WorldButton
        variant="panel"
        size="sm"
        icon
        aria-label={m.world_gear_up()}
        aria-keyshortcuts="Plus"
        disabled={gear >= GEAR_COUNT}
        onClick={() => onShift(1)}
      >
        <PlusIcon />
      </WorldButton>
    </div>
  );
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
  routeId,
  roads,
  renderer,
  flat = false,
  onViewError,
  rider,
  workout,
  ftpW,
  riderMassKg = null,
  eventId,
  resumeFrom,
  onSettings,
  onEnd,
}: {
  route: IslandRoute;
  /** Its id: the riders on it meet */
  routeId: string;
  /** The island's roads, for the map of what lies ahead */
  roads: RoadLine[];
  /** Draws the world; null without WebGL, the HUD goes on alone */
  renderer: WorldView | null;
  /** No 3D: the road ahead and the map drawn flat behind the HUD */
  flat?: boolean;
  /** A frame of the 3D threw: the ride goes on, the world is asked to go flat */
  onViewError?: () => void;
  rider: RiderSetup;
  /** A structured session to ride in ERG; none for a free ride */
  workout: { name: string; plan: ErgPlan } | null;
  ftpW: number | null;
  /** The athlete's weight, for W/kg; null when unknown */
  riderMassKg?: number | null;
  /** The planned session ridden, written down with the ride */
  eventId: number | null;
  /** A ride the app lost (crash, battery), taken up where it was */
  resumeFrom: RideBackup | null;
  onSettings: () => void;
  onEnd: (outcome: RideOutcome) => void;
}) {
  const { metrics, control, slots } = useHub();
  const { minimalHud, rideWithOthers, look } = useSettings();
  // Segments timed, Sparks earned, the route's badge: fed by the loop
  const progress = useRideProgress(route, ftpW);
  const progressRef = useRef(progress);
  progressRef.current = progress;

  // The other riders on the route, on the instance's own server
  const net = useRef<WorldNet | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  useEffect(() => {
    if (!rideWithOthers) return;
    const link = new WorldNet(routeId, lookRef.current);
    net.current = link;
    // For scripted reviews of riding together
    if (import.meta.env.DEV)
      (window as { __worldNet?: WorldNet }).__worldNet = link;
    return () => {
      link.dispose();
      net.current = null;
    };
  }, [routeId, rideWithOthers]);
  useEffect(() => {
    net.current?.setLook(look);
  }, [look]);
  const ftpRef = useRef(ftpW);
  ftpRef.current = ftpW;
  /** The gates as last projected, for the flat view */
  const gatesRef = useRef<GateView[]>([]);
  /** The road shared without the 3D world: the draft from real riders */
  const flatTraffic = useRef(new Traffic());
  const plan = workout?.plan ?? null;

  // Taken up after a crash: where the rider was, what was recorded
  const [resumed] = useState(() => resumeFrom);
  const ride = useRef<RideState>(
    resumed ? { ...resumed.ride, speedMs: 0 } : initialRide(),
  );
  const recorder = useRef(
    resumed ? RideRecorder.restore(resumed.recorder) : new RideRecorder(),
  );
  // Over one second, as Zwift shows it: three lagged behind the legs
  const powerShown = useRef(new RollingAverage(1));
  /** The ride's mean power, zeros counted as Zwift does */
  const rideTally = useRef(
    (() => {
      const tally = new TargetTally();
      for (const sample of resumed?.recorder.samples ?? [])
        tally.add(1, sample.powerW, null);
      return tally;
    })(),
  );
  const sessionTally = useRef(
    Object.assign(new TargetTally(), resumed?.tally ?? {}),
  );
  const intervalTally = useRef(new TargetTally());
  /** The most real riders seen on the road at once, for the analytics */
  const peakRiders = useRef(0);
  const session = useRef<ErgSessionState | null>(
    plan
      ? resumed?.session && resumed.session.index < plan.intervals.length
        ? resumed.session
        : initialSession(plan)
      : null,
  );
  const paused = useRef(false);
  /** The watts ridden, a figure a second, for the power graph */
  const powerHistory = useRef<number[]>(
    resumed?.recorder.samples.map((sample) => sample.powerW) ?? [],
  );
  /** Set when the rider changed the session: send its target now */
  const sendNow = useRef(false);
  const rendererRef = useRef(renderer);
  rendererRef.current = renderer;
  const onViewErrorRef = useRef(onViewError);
  onViewErrorRef.current = onViewError;
  const viewFailed = useRef(false);

  const [hud, setHud] = useState<HudState>(() => ({
    ride: ride.current,
    powerShownW: null,
    avgPowerW: null,
    session: session.current,
    band: null,
    draft: 0,
    others: 0,
    progress: { segment: null, sparks: { balance: 0, earned: 0, rate: 0 } },
  }));
  const [isPaused, setPaused] = useState(false);
  /** The virtual gear (see gears.ts): the loop reads the ref */
  const [gear, setGear] = useState(NEUTRAL_GEAR);
  const gearRef = useRef(NEUTRAL_GEAR);
  const shift = (delta: number) => {
    const next = clampGear(gearRef.current + delta);
    if (next !== gearRef.current) playShift(next > gearRef.current);
    gearRef.current = next;
    setGear(next);
  };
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
    let second = { energy: 0, time: 0 };
    /** The session's gates ahead, projected four times a second */
    let gates: GateView[] = [];
    let sinceGates = Infinity;
    const director = new TrainerDirector(
      rider,
      () => getSettings().trainerDifficulty,
    );
    const loop = (now: number) => {
      // A hidden tab stops the frames: never integrate a long gap at once
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const live = sensorHub.metrics();
      // Averaged over each second ridden (none while paused)
      if (!paused.current) {
        second.energy += (live.powerW ?? 0) * dt;
        second.time += dt;
        if (second.time >= 1) {
          powerHistory.current.push(Math.round(second.energy / second.time));
          second = { energy: 0, time: 0 };
        }
      }
      const others = net.current?.riders() ?? [];
      peakRiders.current = Math.max(peakRiders.current, others.length);
      // The draft: from the 3D world's road, everyone on it; without it,
      // from the real riders alone
      let drag = rendererRef.current?.draftFactor?.();
      if (drag === undefined) {
        const traffic = flatTraffic.current;
        traffic.setLap(route.loop ? routeLength(route) : null);
        traffic.update(
          [
            {
              id: 'player',
              kind: 'player',
              distance: ride.current.distanceM,
              speed: ride.current.speedMs,
              home: 0,
            },
            ...others.map((other) => ({
              id: other.id,
              kind: 'remote' as const,
              distance: other.distance,
              speed: other.speed,
              home: 0,
            })),
          ],
          dt,
        );
        drag = traffic.draft('player');
      }
      if (!paused.current) {
        const power = live.powerW ?? 0;
        const before = ride.current.distanceM;
        // Development only: `__worldWarp = n` rides n times as fast, to try
        // a whole route's segments and badge in a few minutes
        const warp = import.meta.env.DEV
          ? Math.max(1, (window as { __worldWarp?: number }).__worldWarp ?? 1)
          : 1;
        for (let i = 0; i < warp; i++) {
          const fromM = ride.current.distanceM;
          const fromS = ride.current.elapsedS;
          const fromAscent = ride.current.ascentM;
          ride.current = advanceRide(
            ride.current,
            route,
            rider,
            power,
            dt,
            drag,
          );
          progressRef.current.step(
            fromM,
            ride.current.distanceM,
            fromS,
            ride.current.elapsedS,
            power,
            ride.current.ascentM - fromAscent,
          );
        }
        net.current?.send(
          ride.current.distanceM,
          ride.current.speedMs,
          power,
          live.cadenceRpm ?? 0,
        );
        powerShown.current.push(dt, power);
        rideTally.current.add(dt, live.powerW === null ? null : power, null);
        if (plan && session.current) {
          // On target by the step's own measure: watts, heart rate, cadence
          const goal = currentGoal(plan, session.current);
          const value = goal
            ? {
                power: live.powerW,
                heartRate: live.heartRateBpm,
                cadence: live.cadenceRpm,
              }[goal.metric]
            : null;
          const band = goal?.band ?? null;
          sessionTally.current.add(dt, live.powerW, band, value);
          intervalTally.current.add(dt, live.powerW, band, value);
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
          position: (() => {
            const at = placeOnRoute(route, ride.current.distanceM);
            return at ? islandToLatLon(at[0], at[1]) : null;
          })(),
        });
        director.update(sensorHub.getSnapshot().control, {
          dtS: dt,
          targetW:
            plan && session.current ? targetPower(plan, session.current) : null,
          intervalIndex: session.current?.index ?? -1,
          urgent: sendNow.current,
          grade: ride.current.grade,
          elevationM: ride.current.elevationM,
          gear: gearRef.current,
        });
        sendNow.current = false;
      }
      sinceGates += dt;
      if (sinceGates > 0.25) {
        sinceGates = 0;
        gates =
          plan && session.current
            ? gateViews(
                projectGates(
                  plan,
                  session.current,
                  route,
                  rider,
                  ride.current.distanceM,
                  ride.current.speedMs,
                ),
                session.current.bias,
                ftpRef.current,
                plan,
              )
            : [];
        gatesRef.current = gates;
        if (import.meta.env.DEV)
          (window as { __worldGates?: unknown }).__worldGates = {
            at: ride.current.distanceM,
            gates,
          };
      }
      // The picture never takes the ride down with it: this loop also
      // moves the rider, records and drives the trainer
      try {
        rendererRef.current?.frame(paused.current ? 0 : dt, {
          distanceM: ride.current.distanceM,
          speedMs: paused.current ? 0 : ride.current.speedMs,
          cadenceRpm: paused.current ? 0 : (live.cadenceRpm ?? 0),
          grade: ride.current.grade,
          others,
          gates,
        });
      } catch (error) {
        if (!viewFailed.current) {
          viewFailed.current = true;
          reportError(error);
          onViewErrorRef.current?.();
        }
      }
      if (paused.current) ambience.current?.hush();
      else
        // Without the 3D world, the wind and the tyres alone
        ambience.current?.update(
          dt,
          ride.current.speedMs,
          rendererRef.current?.surroundings() ?? {
            crowd: 0,
            village: 0,
            woods: 0,
          },
          drag,
          live.cadenceRpm,
        );
      sinceHud += dt;
      if (sinceHud >= 1 / HUD_HZ) {
        sinceHud = 0;
        setHud({
          ride: ride.current,
          powerShownW: live.powerW === null ? null : powerShown.current.value,
          avgPowerW: rideTally.current.meanPowerW,
          session: session.current,
          band:
            plan && session.current ? targetBand(plan, session.current) : null,
          draft: 1 - drag,
          others: others.length,
          progress: progressRef.current.view(
            ride.current.distanceM,
            ride.current.elapsedS,
            ride.current.speedMs,
            powerShown.current.value ?? 0,
          ),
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
    // The rider may well leave it there: written down now
    if (value) backup.current(false);
    setPaused(value);
    if (!value) setConfirmEnd(false);
  };

  // Written down as it goes: lost with the app, the ride comes back
  const backup = useRef<(ended: boolean) => void>(() => {});
  backup.current = (ended) => {
    void rideBackups.save({
      routeId,
      eventId,
      ended,
      ride: ride.current,
      session: session.current,
      tally: plan
        ? {
            targetS: sessionTally.current.targetS,
            inBandS: sessionTally.current.inBandS,
          }
        : null,
      recorder: recorder.current.snapshot(),
    });
  };
  useEffect(() => {
    const save = () => backup.current(false);
    const timer = setInterval(save, BACKUP_EVERY_MS);
    // A phone in the background may be killed without a word: save first
    const hidden = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', save);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', save);
    };
  }, []);

  const end = () => {
    // Kept until the summary saves or discards it
    backup.current(true);
    const outcome: RideOutcome = {
      record: recorder.current.finish(),
      inTargetShare: plan ? sessionTally.current.inBandShare : null,
      progress: progress.finish(),
    };
    const summary = summarize(outcome.record);
    trackWorld(WorldEvent.ride_ended, {
      route: routeId,
      with_session: plan !== null,
      view: flat ? 'flat' : '3d',
      duration_min: Math.round(summary.timerS / 60),
      distance_km: Math.round(summary.distanceM / 100) / 10,
      ascent_m: summary.ascentM,
      avg_power_w: summary.avgPowerW,
      in_target_pct:
        outcome.inTargetShare === null
          ? null
          : Math.round(outcome.inTargetShare * 100),
      sparks: outcome.progress.sparks,
      segment_records: outcome.progress.records.length,
      route_badge: outcome.progress.badge,
      goals_reached: outcome.progress.goals.length,
      peak_riders: peakRiders.current,
      ride_with_others: rideWithOthers,
    });
    onEnd(outcome);
  };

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
      // Shifting: + / ] up, − / [ down
      case '+':
      case '=':
      case ']':
        return act(() => shift(1));
      case '-':
      case '_':
      case '[':
        return act(() => shift(-1));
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
      : next && goalLabel(next)
        ? m.world_countdown_next_goal({ goal: goalLabel(next)! })
        : m.world_countdown_next_free();

  const pauseButton = (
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
  );

  return (
    <>
      {flat && (
        <FlatRideView
          route={route}
          distanceM={hud.ride.distanceM}
          gates={gatesRef.current}
        />
      )}
      <div className="w-hud">
        <h1 className="sr-only">{workout?.name ?? m.world_free_ride()}</h1>

        {minimalHud ? (
          <>
            <MetricsPanel
              className="absolute top-[calc(var(--safe-top)+2.4vh)] left-1/2 -translate-x-1/2"
              metrics={[
                {
                  label: m.world_hud_power(),
                  value: hud.powerShownW ?? '–',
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
            <div className="flex items-start justify-between gap-[1em] max-sm:gap-[0.5em] max-sm:text-[0.78em]">
              {/* Pause beside the clock: the screen's foot is the graph's */}
              <div className="flex items-start gap-[0.5em]">
                {pauseButton}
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
                    {
                      label: m.world_hud_ascent(),
                      value: Math.round(hud.ride.ascentM),
                      unit: 'm',
                    },
                    {
                      label: m.world_hud_avg_power(),
                      value: hud.avgPowerW ?? '–',
                      unit: 'W',
                    },
                  ]}
                />
              </div>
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

            {/* The power, at the top's middle; on a phone, under the metrics */}
            <div className="absolute top-[calc(var(--safe-top)+1.6vh)] left-1/2 grid -translate-x-1/2 justify-items-center gap-[0.6em] max-sm:hidden">
              <PowerRing
                powerW={hud.powerShownW}
                band={hud.band}
                ftpW={ftpW}
                massKg={riderMassKg}
              />
              <DraftBar draft={hud.draft} />
              {reconnecting && (
                <Chip tone="mango" dot className="bg-[var(--w-panel)]">
                  {m.world_reconnecting()}
                </Chip>
              )}
            </div>

            <div className="mt-[1.2em] flex items-start justify-between gap-[1em]">
              <div className="grid min-w-0 justify-items-start gap-[0.8em]">
                <div className="grid justify-items-center gap-[0.5em] text-[0.8em] sm:hidden">
                  <PowerRing
                    powerW={hud.powerShownW}
                    band={hud.band}
                    ftpW={ftpW}
                    massKg={riderMassKg}
                  />
                  <DraftBar draft={hud.draft} />
                  {reconnecting && (
                    <Chip tone="mango" dot className="bg-[var(--w-panel)]">
                      {m.world_reconnecting()}
                    </Chip>
                  )}
                </div>
                {workout && plan && state && (
                  <SessionCard
                    name={workout.name}
                    plan={plan}
                    state={state}
                    ftpW={ftpW}
                    erg={!!control?.erg}
                    heartRateBpm={metrics.heartRateBpm}
                    cadenceRpm={metrics.cadenceRpm}
                    onSkip={() => updateSession(skipInterval)}
                    onPrevious={() => updateSession(previousInterval)}
                    onBias={(delta) =>
                      updateSession((_, s) => adjustBias(s, delta))
                    }
                  />
                )}
                {/* A finish shows its result; else the segment ahead */}
                {progress.outcome ? (
                  <SegmentResult
                    key={progress.outcome.key}
                    outcome={progress.outcome}
                    onDone={progress.dismissOutcome}
                  />
                ) : (
                  hud.progress.segment && (
                    <SegmentPanel
                      key={`${hud.progress.segment.phase}-${hud.progress.segment.placed.segment.id}-${hud.progress.segment.placed.startM}`}
                      hud={hud.progress.segment}
                    />
                  )
                )}
              </div>
              {/* What lies ahead: the roads at a slant, the route's profile */}
              <div className="grid w-[clamp(15em,24vw,24em)] shrink-0 grid-cols-[minmax(0,1fr)] justify-items-end gap-[0.8em] max-sm:w-[54vw] [@media(max-height:500px)]:w-[13em]">
                <div className="w-panel w-full min-w-0 overflow-hidden rounded-[1.1em]">
                  <MiniMap
                    route={route}
                    roads={roads}
                    distanceM={hud.ride.distanceM}
                  />
                  <div className="flex items-center gap-[0.6em] border-t border-[var(--w-line)] px-[0.8em] py-[0.5em]">
                    <div className="min-w-0 flex-1">
                      <RouteProfile
                        route={route}
                        distanceM={hud.ride.distanceM}
                        bare
                      />
                    </div>
                    <span
                      className="w-display shrink-0 text-[1em] font-semibold whitespace-nowrap"
                      aria-label={`${m.world_hud_grade()} ${climbing ? '' : '−'}${formatGrade(hud.ride.grade)}`}
                    >
                      <span aria-hidden className="mr-[0.25em] text-[0.8em]">
                        {climbing ? '▲' : '▼'}
                      </span>
                      {formatGrade(hud.ride.grade)}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-[0.5em]">
                  {hud.others > 0 && (
                    <Chip tone="sky" className="bg-[var(--w-panel)]">
                      {m.world_hud_riders({ count: hud.others })}
                    </Chip>
                  )}
                  <SparksTicker {...hud.progress.sparks} />
                </div>
                <MomentStack moments={moments} />
              </div>
            </div>

            {/* The watts ridden along the bottom, by zone */}
            <div className="absolute right-0 bottom-0 left-0 pb-[var(--safe-bottom)]">
              <PowerGraph
                samples={powerHistory.current}
                ftpW={ftpW}
                powerW={hud.powerShownW}
              />
            </div>
          </>
        )}

        {/* Shifting, whenever the trainer rides the road (not in ERG) */}
        {!!control?.simulation && !ergActive && !minimalHud && (
          <div className="absolute right-[2.4vw] bottom-[calc(var(--safe-bottom)+max(4.5em,min(13vh,9em))+1.4em)] [@media(max-height:500px)]:bottom-[calc(var(--safe-bottom)+3.6em)]">
            <GearShifter gear={gear} onShift={shift} />
          </div>
        )}
        {minimalHud && (
          <div className="absolute right-[2.4vw] bottom-[calc(var(--safe-bottom)+2.4vh)]">
            {pauseButton}
          </div>
        )}

        {progress.badge && (
          <BadgeCelebration
            kind={route.definition.kind}
            name={routeName(route)}
            sparks={progress.badge.sparks}
            onDone={progress.dismissBadge}
          />
        )}
        {/* One at a time, and never over a badge */}
        {!progress.badge && progress.celebration?.kind === 'level' && (
          <LevelUpCelebration
            key={progress.celebration.key}
            level={progress.celebration.level}
            rewards={progress.celebration.rewards}
            onDone={progress.dismissCelebration}
          />
        )}
        {!progress.badge && progress.celebration?.kind === 'goal' && (
          <GoalToast
            key={progress.celebration.key}
            goal={progress.celebration.goal}
            onDone={progress.dismissCelebration}
          />
        )}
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
