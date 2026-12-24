import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';

import { breath } from '../../pace';
import { prepareDetail } from '../../rider/detail';
import { getSettings } from '../../settings';
import { formatKm } from '../../ui/format';
import { RouteSilhouette } from '../../ui/hub-screen';
import { Segmented, Slider, Switch, WorldButton } from '../../ui/kit';
import '../../world.css';
import { type IslandData, loadIsland } from '../island-data';
import { ISLAND_HALF_SIZE } from '../relief';
import { IslandRenderer, type RenderOptions } from '../render/island-renderer';
import { buildKit } from '../render/kit';
import type { NatureSet } from '../render/kit';
import type { IslandRoute } from '../routes';
import { capture } from './capture';
import { FlyControls } from './fly-controls';

const SEED = 20261117;

declare global {
  interface Window {
    /** The loaded island, to inspect from the console */
    __island?: IslandData;
    /** Its renderer, to measure what each part of the scene costs */
    __islandRenderer?: IslandRenderer;
    __islandExplorer?: (step: {
      position?: [number, number, number];
      look?: [number, number, number];
      ride?: string;
      at?: number;
      hour?: number;
      inspect?: string;
    }) => void;
  }
}

/** The route names, from their Paraglide keys */
const routeName = (route: IslandRoute) =>
  (m as unknown as Record<string, () => string>)[
    route.definition.nameKey
  ]?.() ?? route.id;

/** Sun from the hour: east at 6, high at 13, west at 20 */
function sunAt(hour: number) {
  const t = (hour - 6) / 14;
  return {
    azimuth: Math.PI * (0.35 + t * 1.3),
    elevation: Math.max(0.05, Math.sin(t * Math.PI) * 1.05),
  };
}

function Minimap({
  island,
  route,
  camera,
  onTeleport,
}: {
  island: IslandData;
  route: IslandRoute | null;
  camera: { x: number; z: number; yaw: number };
  onTeleport: (x: number, z: number) => void;
}) {
  const size = 260;
  const base = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(size, size);
    const field = island.ground.relief;
    for (let j = 0; j < size; j += 1)
      for (let i = 0; i < size; i += 1) {
        const gi = Math.round((i / (size - 1)) * (field.size - 1));
        const gj = Math.round((j / (size - 1)) * (field.size - 1));
        const h = field.heights[gj * field.size + gi];
        const hx =
          field.heights[gj * field.size + Math.min(field.size - 1, gi + 2)] - h;
        const shade = Math.max(0.55, Math.min(1.2, 1 - hx * 0.04));
        const c =
          h < 0
            ? [17, 28, 82]
            : h < 3
              ? [234, 211, 154]
              : h < 250
                ? [92 + h * 0.1, 150 - h * 0.15, 70]
                : [150, 145, 140];
        const k = (j * size + i) * 4;
        image.data[k] = c[0] * (h < 0 ? 1 : shade);
        image.data[k + 1] = c[1] * (h < 0 ? 1 : shade);
        image.data[k + 2] = c[2] * (h < 0 ? 1 : shade);
        image.data[k + 3] = 255;
      }
    context.putImageData(image, 0, 0);
    context.strokeStyle = 'rgba(5,12,52,0.85)';
    context.lineWidth = 1.5;
    for (const road of island.roads) {
      context.beginPath();
      for (let k = 0; k < road.xs.length; k += 4) {
        const x =
          ((road.xs[k] + ISLAND_HALF_SIZE) / (2 * ISLAND_HALF_SIZE)) * size;
        const z =
          ((road.zs[k] + ISLAND_HALF_SIZE) / (2 * ISLAND_HALF_SIZE)) * size;
        if (k) context.lineTo(x, z);
        else context.moveTo(x, z);
      }
      context.stroke();
    }
    return canvas;
  }, [island]);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext('2d');
    if (!context) return;
    const toMap = (v: number) =>
      ((v + ISLAND_HALF_SIZE) / (2 * ISLAND_HALF_SIZE)) * size;
    context.drawImage(base, 0, 0);
    if (route) {
      context.strokeStyle = '#4cffa9';
      context.lineWidth = 3;
      context.beginPath();
      for (let k = 0; k < route.xs.length; k += 4) {
        if (k) context.lineTo(toMap(route.xs[k]), toMap(route.zs[k]));
        else context.moveTo(toMap(route.xs[k]), toMap(route.zs[k]));
      }
      context.stroke();
    }
    const x = toMap(camera.x);
    const z = toMap(camera.z);
    context.fillStyle = '#fff';
    context.beginPath();
    context.arc(x, z, 4, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#fff';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(x, z);
    context.lineTo(
      x - Math.sin(camera.yaw) * 14,
      z - Math.cos(camera.yaw) * 14,
    );
    context.stroke();
  }, [base, route, camera]);
  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="cursor-crosshair rounded-[14px]"
      title="Click to fly there"
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const fx = (event.clientX - rect.left) / rect.width;
        const fz = (event.clientY - rect.top) / rect.height;
        onTeleport(
          fx * 2 * ISLAND_HALF_SIZE - ISLAND_HALF_SIZE,
          fz * 2 * ISLAND_HALF_SIZE - ISLAND_HALF_SIZE,
        );
      }}
    />
  );
}

/**
 * Dev-only island explorer: fly anywhere, ride any route, switch the costly
 * parts on and off, read what each costs. Not in production builds.
 */
export default function IslandExplorer() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [island, setIsland] = useState<IslandData | null>(null);
  const [nature, setNature] = useState<NatureSet | null | 'loading'>('loading');
  useEffect(() => {
    // React runs this twice in development: a second island would build a
    // second renderer, and dropping the first loses the canvas's context
    let cancelled = false;
    // The rider's simplifier first, as the game loads it: reduced riders
    void Promise.all([loadIsland(SEED), prepareDetail()]).then(([data]) => {
      if (cancelled) return;
      window.__island = data;
      setIsland(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const view = useRef<IslandRenderer | null>(null);
  const controls = useRef<FlyControls | null>(null);
  const [selected, setSelected] = useState<IslandRoute | null>(null);
  const [mode, setMode] = useState<'fly' | 'ride'>('fly');
  const [speedKmh, setSpeedKmh] = useState(32);
  const [hour, setHour] = useState(15.5);
  const [captured, setCaptured] = useState<string | null>(null);
  // Read by the capture, from the render loop's closure
  const hourRef = useRef(hour);
  hourRef.current = hour;
  const [options, setOptions] = useState<RenderOptions>({
    shadows: true,
    grass: true,
    scenery: true,
    fog: true,
    post: true,
    pixelRatio: 1.5,
    reach: 1,
    riders: 10,
  });
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [stats, setStats] = useState({
    fps: 0,
    calls: 0,
    triangles: 0,
    trees: 0,
    grass: 0,
  });
  const [camera, setCamera] = useState({ x: 0, z: 0, yaw: 0, height: 0 });
  const ride = useRef({ distance: 0, mode, route: selected, speed: speedKmh });
  ride.current.mode = mode;
  ride.current.route = selected;
  ride.current.speed = speedKmh;

  useEffect(() => {
    let cancelled = false;
    // The generated kit: built in a few milliseconds, nothing to download
    if (!cancelled) setNature(buildKit());
    return () => {
      cancelled = true;
    };
  }, []);

  // The renderer is built in short turns (see IslandRenderer.create)
  const [built, setBuilt] = useState<IslandRenderer | null>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element || nature === 'loading' || !island) return;
    let cancelled = false;
    let made: IslandRenderer | null = null;
    // A turn first: in development React runs this effect twice, and a
    // renderer made at once for the first would take the canvas with it
    void breath()
      .then(() =>
        cancelled
          ? null
          : IslandRenderer.create(element, island, nature, getSettings().look),
      )
      .then((renderer) => {
        if (!renderer) return;
        if (cancelled) return renderer.dispose();
        made = renderer;
        setBuilt(renderer);
      });
    return () => {
      cancelled = true;
      setBuilt(null);
      made?.dispose();
    };
  }, [island, nature]);

  useEffect(() => {
    const element = canvas.current;
    const renderer = built;
    if (!element || !renderer || !island) return;
    view.current = renderer;
    const fly = new FlyControls(renderer.camera, element, (x, z) =>
      renderer.ground(x, z),
    );
    controls.current = fly;
    // Start above the harbour, looking at the Pic
    renderer.camera.position.set(0, 120, 2100);
    fly.lookAt(new THREE.Vector3(-250, 200, -900));
    const resize = () =>
      renderer.setSize(element.clientWidth, element.clientHeight);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);

    let frame = 0;
    let last = performance.now();
    let fps = 60;
    let sinceStats = 0;
    const chase = new THREE.Vector3();
    const look = new THREE.Vector3();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
      const state = ride.current;
      let focus: THREE.Vector3;
      if (state.mode === 'ride' && state.route) {
        state.distance += (state.speed / 3.6) * dt;
        // The rider as the game draws them in a ride: the pack's riders are
        // copies of theirs, and the stats are the ride's
        renderer.rider.setDetail('game');
        const pose = renderer.placeRider(
          state.distance,
          state.speed / 3.6,
          dt,
          state.route,
        );
        const { x, z } = pose;
        renderer.rider.update(dt, 88, state.speed / 3.6, pose.grade);
        renderer.ridePack(dt, state.route, state.distance, state.speed / 3.6);
        chase.set(x - pose.dx * 7, pose.y + 2.9, z - pose.dz * 7);
        const k = 1 - Math.exp(-dt * 3.5);
        renderer.camera.position.lerp(chase, k);
        renderer.camera.position.y = Math.max(
          renderer.camera.position.y,
          renderer.ground(
            renderer.camera.position.x,
            renderer.camera.position.z,
          ) + 1.2,
        );
        look.lerp(
          new THREE.Vector3(x + pose.dx * 5, pose.y + 1.2, z + pose.dz * 5),
          k,
        );
        renderer.camera.lookAt(look);
        focus = renderer.rider.object.position;
      } else {
        fly.update(dt);
        focus = renderer.camera.position.clone();
        focus.y = renderer.ground(focus.x, focus.z);
      }
      renderer.render(dt, focus);
      sinceStats += dt;
      if (sinceStats > 0.25) {
        sinceStats = 0;
        setStats({ fps: Math.round(fps), ...renderer.stats() });
        const p = renderer.camera.position;
        const direction = new THREE.Vector3();
        renderer.camera.getWorldDirection(direction);
        setCamera({
          x: p.x,
          z: p.z,
          yaw: Math.atan2(-direction.x, -direction.z),
          height: p.y - renderer.ground(p.x, p.z),
        });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    // Captures for a review of the map: K takes one, N asks for a note
    // first. Saved by the dev server (see scripts/world-capture-plugin.ts)
    const onCaptureKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, select, textarea'))
        return;
      if (event.code !== 'KeyK' && event.code !== 'KeyN') return;
      const note =
        event.code === 'KeyN'
          ? (window.prompt('Note for this capture') ?? '')
          : '';
      const state = ride.current;
      const riding = state.mode === 'ride' && state.route;
      const focus = riding
        ? renderer.rider.object.position.clone()
        : renderer.camera.position
            .clone()
            .setY(
              renderer.ground(
                renderer.camera.position.x,
                renderer.camera.position.z,
              ),
            );
      setCaptured('…');
      capture({
        renderer,
        island,
        canvas: element,
        mode: state.mode,
        route: riding
          ? { id: state.route!.id, distanceM: Math.round(state.distance) }
          : null,
        hour: hourRef.current,
        options: optionsRef.current,
        note,
        focus,
      })
        .then((file) => setCaptured(file))
        .catch((error: unknown) => setCaptured(`Failed: ${String(error)}`));
    };
    window.addEventListener('keydown', onCaptureKey);

    window.__islandRenderer = renderer;
    // For scripted reviews: place the camera or start a ride from the console
    window.__islandExplorer = (step) => {
      if (step.position) {
        ride.current.mode = 'fly';
        setMode('fly');
        renderer.camera.position.set(...step.position);
        if (step.look) fly.lookAt(new THREE.Vector3(...step.look));
      }
      if (step.ride) {
        const route = island.routes.find((r) => r.id === step.ride) ?? null;
        setSelected(route);
        ride.current.route = route;
        ride.current.mode = 'ride';
        ride.current.distance = step.at ?? 0;
        setMode('ride');
      }
      if (step.hour !== undefined) setHour(step.hour);
      if (step.inspect) {
        // The nth placement of a model, seen from a few metres
        const matches = island.scenery.filter((p) =>
          p.model.startsWith(step.inspect!),
        );
        const p = matches[(step.at ?? 0) % Math.max(1, matches.length)];
        if (p) {
          ride.current.mode = 'fly';
          setMode('fly');
          renderer.camera.position.set(p.x + 14, p.y + 5, p.z + 14);
          fly.lookAt(new THREE.Vector3(p.x, p.y + 4, p.z));
        }
      }
    };
    return () => {
      window.removeEventListener('keydown', onCaptureKey);
      delete window.__islandExplorer;
      delete window.__islandRenderer;
      cancelAnimationFrame(frame);
      observer.disconnect();
      fly.dispose();
      view.current = null;
    };
  }, [built, island]);

  useEffect(() => {
    view.current?.setOptions(options);
  }, [options, nature]);
  useEffect(() => {
    const { azimuth, elevation } = sunAt(hour);
    view.current?.setSun(azimuth, elevation);
  }, [hour, nature]);
  useEffect(() => {
    const renderer = view.current;
    if (!renderer) return;
    renderer.highlightRoute(mode === 'fly' ? selected : null);
    renderer.rider.object.visible = mode === 'ride';
  }, [selected, mode, nature]);

  const flyTo = (x: number, z: number, height = 70) => {
    const renderer = view.current;
    const fly = controls.current;
    if (!renderer || !fly) return;
    setMode('fly');
    renderer.camera.position.set(x, renderer.ground(x, z) + height, z);
  };

  const toggle = (
    key: keyof Omit<RenderOptions, 'pixelRatio' | 'riders' | 'reach'>,
    label: string,
  ) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      {label}
      <Switch
        aria-label={label}
        checked={options[key]}
        onCheckedChange={(on) => setOptions((o) => ({ ...o, [key]: on }))}
      />
    </label>
  );

  if (!island)
    return (
      <div className="world-root fixed inset-0 grid place-items-center text-[var(--w-mute)]">
        Loading the island…
      </div>
    );

  return (
    <div className="world-root fixed inset-0 overflow-hidden">
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      {nature === 'loading' && (
        <div className="absolute inset-0 grid place-items-center text-[var(--w-mute)]">
          Loading the nature set…
        </div>
      )}

      <aside className="absolute top-4 bottom-4 left-4 flex w-[330px] flex-col gap-4 overflow-y-auto rounded-[18px] bg-[var(--w-panel)] p-4">
        <header>
          <p className="w-label">Dev · island explorer</p>
          <div className="flex items-start justify-between gap-2">
            <h1 className="w-display text-2xl font-bold">L'île</h1>
            <WorldButton asChild variant="secondary" size="sm">
              <Link to="/world/catalogue">Modèles</Link>
            </WorldButton>
          </div>
          <p className="mt-1 text-xs text-[var(--w-mute)]">
            Seed {SEED} ·{' '}
            {Object.entries(island.timings)
              .map(([k, v]) => `${k} ${v} ms`)
              .join(' · ')}
          </p>
        </header>

        <section className="grid gap-1 text-xs text-[var(--w-mute)]">
          <p>
            <kbd>K</kbd> capture the view for a review · <kbd>N</kbd> with a
            note
          </p>
          {captured && <p className="break-all">{captured}</p>}
        </section>

        <section className="grid gap-2">
          <p className="w-label">Routes</p>
          {island.routes.map((route) => (
            <button
              key={route.id}
              type="button"
              onClick={() => setSelected(route)}
              className={cn(
                'grid gap-1 rounded-[12px] bg-[var(--w-surface)] px-3 py-2 text-left transition-colors hover:bg-[var(--w-surface-2)]',
                selected?.id === route.id &&
                  'outline-2 outline-[var(--w-mint)]',
              )}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="w-display font-semibold">
                  {routeName(route)}
                </span>
                <span className="text-xs text-[var(--w-mute)] tabular-nums">
                  {formatKm(route.points[route.points.length - 1].distanceM, 1)}{' '}
                  km · +{Math.round(route.ascentM)} m
                </span>
              </span>
              {selected?.id === route.id && (
                <>
                  <RouteSilhouette route={route} className="h-10 w-full" />
                  <span className="text-xs text-[var(--w-mute)]">
                    Max {(route.maxGrade * 100).toFixed(1)} % ·{' '}
                    {route.loop ? 'loop' : 'out and back'}
                  </span>
                </>
              )}
            </button>
          ))}
          {selected && (
            <div className="flex gap-2">
              <WorldButton
                size="sm"
                onClick={() => {
                  ride.current.distance = 0;
                  setMode('ride');
                }}
              >
                Ride it
              </WorldButton>
              <WorldButton
                size="sm"
                variant="secondary"
                onClick={() => flyTo(selected.xs[0], selected.zs[0], 90)}
              >
                Fly to start
              </WorldButton>
              {mode === 'ride' && (
                <WorldButton
                  size="sm"
                  variant="ghost"
                  onClick={() => setMode('fly')}
                >
                  Free camera
                </WorldButton>
              )}
            </div>
          )}
          {mode === 'ride' && (
            <div>
              <p className="flex justify-between text-sm">
                Speed <span className="tabular-nums">{speedKmh} km/h</span>
              </p>
              <Slider
                aria-label="Speed"
                value={speedKmh}
                min={5}
                max={120}
                step={1}
                onValueChange={setSpeedKmh}
              />
            </div>
          )}
        </section>

        <section className="grid gap-3">
          <p className="w-label">Light</p>
          <div>
            <p className="flex justify-between text-sm">
              Time{' '}
              <span className="tabular-nums">
                {Math.floor(hour)}:
                {String(Math.round((hour % 1) * 60)).padStart(2, '0')}
              </span>
            </p>
            <Slider
              aria-label="Time of day"
              value={hour}
              min={6.5}
              max={19.5}
              step={0.25}
              onValueChange={setHour}
            />
          </div>
          <p className="w-label mt-1">Cost</p>
          {toggle('shadows', 'Shadows')}
          {toggle('scenery', 'Trees and rocks')}
          {toggle('grass', 'Grass and flowers')}
          {toggle('fog', 'Haze')}
          {toggle('post', 'Bloom and grade')}
          <Segmented
            aria-label="Pixel ratio"
            value={String(options.pixelRatio)}
            onValueChange={(value) =>
              setOptions((o) => ({ ...o, pixelRatio: Number(value) }))
            }
            options={[
              { value: '1', label: '1×' },
              { value: '1.5', label: '1.5×' },
              { value: '2', label: '2×' },
            ]}
          />
        </section>

        <section className="grid grid-cols-2 gap-1 text-xs tabular-nums text-[var(--w-text-soft)]">
          <span>{stats.fps} fps</span>
          <span>{stats.calls} draws</span>
          <span>{(stats.triangles / 1e6).toFixed(2)} M tris</span>
          <span>{stats.trees} trees, rocks</span>
          <span>{stats.grass} grass</span>
          <span>{Math.round(camera.height)} m above ground</span>
        </section>

        <p className="mt-auto text-xs leading-relaxed text-[var(--w-mute)]">
          Click the view to steer with the mouse (Esc to let go). WASD move,
          Space/E up, C/Q down, Shift faster, wheel for speed.
        </p>
      </aside>

      <div className="absolute right-4 bottom-4 rounded-[18px] bg-[var(--w-panel)] p-2">
        <Minimap
          island={island}
          route={selected}
          camera={camera}
          onTeleport={(x, z) => flyTo(x, z, 120)}
        />
      </div>
    </div>
  );
}
