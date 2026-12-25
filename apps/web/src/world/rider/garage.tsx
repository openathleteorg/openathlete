import { cn } from '@/utils/shadcn';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import { Slider, Switch, WorldButton } from '../ui/kit';
import '../world.css';
import { type Detail, prepareDetail } from './detail';
import {
  type BikeFit,
  type BikeModel,
  type BikeSpec,
  DEFAULT_BIKE,
  DEFAULT_RIDER,
  type Posture,
  type RiderModel,
  type RiderSpec,
} from './spec';

/**
 * Dev-only garage: the rider and the bike in a studio, every choice of
 * their specs at hand, pedalling or still, on a turntable. Feedback on the
 * characters happens here before they reach the island.
 *
 * The builders are looked up rather than imported: while one is being
 * written the page still opens, showing what exists.
 */

type BuildBike = (spec: BikeSpec, detail?: Detail) => BikeModel;
type BuildRider = (spec: RiderSpec, detail?: Detail) => RiderModel;

const builders = import.meta.glob<{
  buildBike?: BuildBike;
  buildRider?: BuildRider;
}>(['./bike.ts', './rider.ts']);

async function loadBuilders() {
  const loaded: { bike?: BuildBike; rider?: BuildRider } = {};
  // The simplifier first: until it is loaded, models come out at full detail
  await prepareDetail();
  for (const load of Object.values(builders)) {
    const module = await load();
    if (module.buildBike) loaded.bike = module.buildBike;
    if (module.buildRider) loaded.rider = module.buildRider;
  }
  return loaded;
}

/** A size M road bike's contact points, while no bike is built */
const STAND_IN_FIT: BikeFit = {
  saddle: new THREE.Vector3(-0.12, 0.98, 0),
  hoods: [
    new THREE.Vector3(0.44, 0.92, 0.2),
    new THREE.Vector3(0.44, 0.92, -0.2),
  ],
  drops: [
    new THREE.Vector3(0.48, 0.8, 0.2),
    new THREE.Vector3(0.48, 0.8, -0.2),
  ],
  bottomBracket: new THREE.Vector3(0, 0.27, 0),
  crankLength: 0.1725,
  pedalOffset: 0.075,
  wheelRadius: 0.35,
};

type View = 'both' | 'rider' | 'bike' | 'face' | 'helmet' | 'glasses';

/** The close-up views: the head or a piece of gear on its own */
const CLOSE_PARTS: Partial<Record<View, string[]>> = {
  face: ['head', 'eye', 'fringe', 'hair', 'beard'],
  helmet: ['helmet'],
  glasses: ['glasses'],
};
const HEAD_PARTS = ['head', 'eye', 'fringe', 'hair', 'beard'];
/** Where a close-up stands, its face towards +x */
const CLOSE_UP = new THREE.Vector3(0, 1.1, 0);
const CLOSE_CAMERA = new THREE.Vector3(0.9, 1.32, 0.48);
const CLOSE_TARGET = new THREE.Vector3(0.02, 1.25, 0);
const WIDE_CAMERA = new THREE.Vector3(1.6, 1.45, -3.6);
const WIDE_TARGET = new THREE.Vector3(0, 0.75, 0);

interface GarageStep {
  rider?: Partial<RiderSpec>;
  bike?: Partial<BikeSpec>;
  view?: View;
  camera?: [number, number, number];
  target?: [number, number, number];
  spin?: boolean;
  pedal?: boolean;
  /** In the helmet and glasses close-ups, the head under them */
  withHead?: boolean;
  crank?: number;
  posture?: Posture;
  detail?: Detail;
}

declare global {
  interface Window {
    /** Drives the garage from a test script: specs, view, camera */
    __garage?: (step: GarageStep) => void;
    __handAt?: () => [number, number, number] | null;
    /** Each mesh drawn and its triangles, for budgeting the details */
    __garageStats?: () => Record<string, number>;
  }
}

const PALETTE = [
  0xf6f4ee, 0x16171c, 0x13205f, 0x6ec1fc, 0xd078f7, 0xff8c5c, 0x4cffa9,
  0xe2432f, 0xf1c232, 0x2f8f4e, 0x1f6fd1, 0xff5fa2, 0x7a7d85, 0x8a5a3c,
];
const SKINS = [0xeed7c8, 0xdcbaa0, 0xc49c7c, 0xa27a5c, 0x7e5842, 0x563c2e];
const HAIRS = [
  0x16120f, 0x4a3222, 0x8a5a32, 0xc9964f, 0xe6cf8f, 0xa33b1f, 0xb9b6b0,
];
const EYES = [0x5a4632, 0x3a6fa8, 0x4f7a45, 0x7f8a92, 0x2b1d14];

/** One choice among several, as wrapping chips */
function Choices<T extends string | number | boolean>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(([option, label]) => (
        <button
          key={String(option)}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
          className={cn(
            'rounded-[9px] px-2.5 py-1 text-xs transition-colors',
            option === value
              ? 'bg-white font-semibold text-[var(--w-night)]'
              : 'bg-[var(--w-surface)] text-[var(--w-text-soft)] hover:bg-[var(--w-surface-2)]',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** A colour: the palette's swatches, and any other through the picker */
function Swatches({
  value,
  colours = PALETTE,
  onChange,
  label,
}: {
  value: number;
  colours?: number[];
  onChange: (value: number) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1" aria-label={label}>
      {colours.map((colour) => (
        <button
          key={colour}
          type="button"
          aria-label={hex(colour)}
          aria-pressed={colour === value}
          onClick={() => onChange(colour)}
          className={cn(
            'size-5 rounded-full border border-white/20',
            colour === value &&
              'ring-2 ring-white ring-offset-1 ring-offset-[var(--w-panel)]',
          )}
          style={{ background: hex(colour) }}
        />
      ))}
      <input
        type="color"
        aria-label={`${label} : autre couleur`}
        value={hex(value)}
        onChange={(event) =>
          onChange(parseInt(event.target.value.slice(1), 16))
        }
        className="size-5 cursor-pointer rounded-full border-0 bg-transparent p-0"
      />
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <p className="text-xs text-[var(--w-mute)]">{label}</p>
      {children}
    </div>
  );
}

function Group({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-3 border-t border-white/10 pt-3">
      <p className="w-label">{title}</p>
      {children}
    </section>
  );
}

const pick = <T,>(list: readonly T[], random = Math.random) =>
  list[Math.floor(random() * list.length)];

/** A random rider and bike: to see many combinations quickly */
function shuffle(): { rider: RiderSpec; bike: BikeSpec } {
  return {
    rider: {
      build: Math.random(),
      height: 1.6 + Math.random() * 0.3,
      skin: pick(SKINS),
      face: Math.floor(Math.random() * 4),
      eyes: pick(EYES),
      hair: {
        style: pick([
          'bald',
          'buzz',
          'short',
          'messy',
          'ponytail',
          'bun',
          'long',
          'curly',
        ] as const),
        colour: pick(HAIRS),
      },
      facialHair: pick([
        'none',
        'none',
        'stubble',
        'moustache',
        'beard',
      ] as const),
      helmet: {
        style: pick(['road', 'road', 'aero', 'classic'] as const),
        colour: pick(PALETTE),
        accent: pick(PALETTE),
      },
      glasses: {
        style: pick(['none', 'wrap', 'wrap', 'round', 'shield'] as const),
        frame: pick(PALETTE),
        lens: pick([0x3a8fd8, 0xd8603a, 0x2b2b30, 0x9b5fd8]),
      },
      jersey: {
        pattern: pick([
          'plain',
          'band',
          'stripes',
          'hoops',
          'sash',
          'gradient',
          'dots',
          'panels',
        ] as const),
        primary: pick(PALETTE),
        secondary: pick(PALETTE),
        accent: pick(PALETTE),
        long: Math.random() < 0.2,
      },
      shorts: {
        style: pick(['bib', 'bib', 'shorts', 'knickers'] as const),
        colour: pick([0x16171c, 0x13205f, 0x16171c, pick(PALETTE)]),
        accent: pick(PALETTE),
      },
      socks: {
        length: pick(['low', 'mid', 'high'] as const),
        colour: pick(PALETTE),
        accent: pick(PALETTE),
      },
      shoes: {
        colour: pick(PALETTE),
        accent: pick(PALETTE),
        sole: pick([0x16171c, 0xf6f4ee]),
      },
      gloves: Math.random() < 0.7 ? { colour: pick(PALETTE) } : null,
    },
    bike: {
      frame: pick([
        'aero',
        'climber',
        'endurance',
        'classic',
        'gravel',
      ] as const),
      frameColour: pick(PALETTE),
      accent: pick(PALETTE),
      gloss: Math.random(),
      wheels: pick(['shallow', 'mid', 'deep', 'disc', 'spoked'] as const),
      rimColour: pick([0x1c1d22, 0xc9ccd1, 0x1c1d22]),
      tyre: pick(['slick', 'file', 'tread', 'gravel'] as const),
      tyreWidth: pick([25, 28, 32, 40]),
      tanWall: Math.random() < 0.3,
      barTape: pick(PALETTE),
      saddle: pick([0x1c1d22, 0xf6f4ee, 0x8a5a3c]),
      size: pick(['S', 'M', 'L'] as const),
    },
  };
}

export default function Garage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [rider, setRider] = useState<RiderSpec>(DEFAULT_RIDER);
  const [bike, setBike] = useState<BikeSpec>(DEFAULT_BIKE);
  const [view, setView] = useState<View>('both');
  const [pedal, setPedal] = useState(true);
  const [posture, setPosture] = useState<Posture>('hoods');
  // The models' detail: the source as sculpted, or reduced as in the game
  const [detail, setDetail] = useState<Detail>('high');
  const postureNow = useRef(posture);
  postureNow.current = posture;
  const [cadence, setCadence] = useState(85);
  const [turntable, setTurntable] = useState(false);
  const [withHead, setWithHead] = useState(false);
  const [tab, setTab] = useState<'rider' | 'bike'>('rider');
  const [made, setMade] = useState<{ bike: boolean; rider: boolean }>({
    bike: false,
    rider: false,
  });
  const [sheet, setSheet] = useState('');
  const stage = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    holder: THREE.Group;
    bike: BikeModel | null;
    rider: RiderModel | null;
    crank: number;
    wheels: number;
  } | null>(null);
  const live = useRef({
    pedal,
    cadence,
    turntable, // A crank angle the test hook pins the cranks at; null lets them turn
    crank: null as number | null,
  });
  live.current = { ...live.current, pedal, cadence, turntable };

  // The studio: a soft cyclorama, a key light, a rim light, an environment
  // for the reflections of paint and metal, a podium
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const renderer = new THREE.WebGLRenderer({
      canvas: element,
      antialias: true,
    });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const scene = new THREE.Scene();
    const environment = new THREE.PMREMGenerator(renderer).fromScene(
      new RoomEnvironment(),
      0.04,
    ).texture;
    scene.environment = environment;
    scene.environmentIntensity = 0.55;
    // The backdrop: a big sphere, night blue at the top fading to a warm grey floor
    const backdrop = new THREE.Mesh(
      new THREE.SphereGeometry(40, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  float up = vDirection.y;
  vec3 top = vec3(0.05, 0.08, 0.2);
  vec3 middle = vec3(0.2, 0.25, 0.38);
  vec3 colour = mix(middle, top, smoothstep(0.0, 0.7, up));
  colour = mix(colour, vec3(0.12, 0.13, 0.17), smoothstep(0.0, -0.3, up));
  gl_FragColor = vec4(colour, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      }),
    );
    scene.add(backdrop);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(30, 96).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x24272f, roughness: 0.85 }),
    );
    floor.receiveShadow = true;
    scene.add(floor);
    const podium = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.68, 0.06, 96),
      new THREE.MeshStandardMaterial({
        color: 0x262a35,
        roughness: 0.85,
        metalness: 0,
      }),
    );
    podium.position.y = 0.03;
    podium.receiveShadow = true;
    scene.add(podium);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.64, 0.008, 6, 160).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x6ec1fc }),
    );
    ring.position.y = 0.062;
    scene.add(ring);
    const key = new THREE.DirectionalLight(0xfff2e0, 2.6);
    key.position.set(3, 5, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -2.5;
    key.shadow.camera.right = 2.5;
    key.shadow.camera.top = 2.5;
    key.shadow.camera.bottom = -2.5;
    key.shadow.bias = -0.0002;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(0x9fd0ff, 1.6);
    rim.position.set(-4, 3, -3);
    const fill = new THREE.HemisphereLight(0xc8dcff, 0x3a3328, 0.5);
    scene.add(key, rim, fill);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 200);
    // The drive side, three-quarters front, as bikes are photographed
    camera.position.copy(WIDE_CAMERA);
    const controls = new OrbitControls(camera, element);
    controls.enableDamping = true;
    controls.target.copy(WIDE_TARGET);
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 0.12;
    controls.maxDistance = 12;
    const holder = new THREE.Group();
    holder.position.y = 0.06;
    scene.add(holder);
    stage.current = {
      renderer,
      scene,
      camera,
      controls,
      holder,
      bike: null,
      rider: null,
      crank: 0,
      wheels: 0,
    };

    const resize = () => {
      renderer.setSize(element.clientWidth, element.clientHeight, false);
      camera.aspect = element.clientWidth / Math.max(1, element.clientHeight);
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const s = stage.current;
      if (s) {
        const {
          pedal: moving,
          cadence: rpm,
          turntable: spin,
          crank: fixed,
        } = live.current;
        if (fixed !== null) s.crank = fixed;
        else if (moving) s.crank += (rpm / 60) * Math.PI * 2 * dt;
        // The wheels turn as fast as a 50 × 17 gear drives them
        if (moving && fixed === null)
          s.wheels += (rpm / 60) * Math.PI * 2 * dt * (50 / 17);
        // Harder at a higher cadence: more rocking, more pull on the bar
        s.rider?.pose(
          s.crank,
          dt,
          moving ? Math.min(1, Math.max(0.2, (rpm - 50) / 70)) : 0.1,
        );
        s.bike?.setCrank(s.crank, s.rider?.pedalPitch(s.crank));
        s.bike?.setWheels(s.wheels);
        if (s.bike) s.bike.object.rotation.x = s.rider?.object.rotation.x ?? 0;
        if (spin) holder.rotation.y += dt * 0.35;
      }
      controls.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      stage.current?.bike?.dispose();
      stage.current?.rider?.dispose();
      environment.dispose();
      renderer.dispose();
      stage.current = null;
    };
  }, []);

  // The bike and the rider, rebuilt as their specs change
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const s = stage.current;
      if (!s) return;
      const build = await loadBuilders();
      if (cancelled) return;
      const started = performance.now();
      s.bike?.dispose();
      s.rider?.dispose();
      s.holder.clear();
      const parts = CLOSE_PARTS[view];
      s.bike =
        !parts && view !== 'rider' && build.bike
          ? build.bike(bike, detail)
          : null;
      const bikeMs = performance.now() - started;
      // The face is reviewed bare, and the glasses on a head whose hair no
      // helmet carved
      const shown: RiderSpec =
        view === 'face' || view === 'glasses'
          ? {
              ...rider,
              helmet: { ...rider.helmet, style: 'none' },
              glasses:
                view === 'face'
                  ? { ...rider.glasses, style: 'none' }
                  : rider.glasses,
            }
          : rider;
      s.rider =
        view !== 'bike' && build.rider ? build.rider(shown, detail) : null;
      const riderMs = performance.now() - started - bikeMs;
      const fit =
        s.bike?.fit ??
        (build.bike ? build.bike(bike, detail).fit : STAND_IN_FIT);
      if (s.bike) s.holder.add(s.bike.object);
      if (s.rider) {
        s.rider.mount(fit);
        // A new rider takes the posture at once
        s.rider.setPosture(postureNow.current, true);
      }
      if (s.rider && parts) {
        // The head's parts, taken off the rider and stood on their own:
        // the rider itself stays out of the scene
        const wanted = withHead ? [...parts, ...HEAD_PARTS] : parts;
        const bone = s.rider.object.children.find(
          (child) => child instanceof THREE.Bone && child.name === 'head',
        );
        const group = new THREE.Group();
        bone?.children.forEach((child) => {
          if (!(child instanceof THREE.Mesh) || !wanted.includes(child.name))
            return;
          const part = new THREE.Mesh(child.geometry, child.material);
          part.position.copy(child.position);
          part.quaternion.copy(child.quaternion);
          part.scale.copy(child.scale);
          group.add(part);
        });
        group.position.copy(CLOSE_UP);
        // Looking level ahead: the riding pose tips the head back a little
        group.rotation.z = -0.08;
        s.holder.add(group);
      } else {
        if (s.rider) s.holder.add(s.rider.object);
        // The bike stands centred on the podium: rear axle at x = 0, front
        // axle a wheelbase ahead
        s.holder.children.forEach((child) => (child.position.x = -0.5));
      }
      s.holder.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      let triangles = 0;
      let draws = 0;
      s.holder.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        draws += 1;
        const g = child.geometry;
        triangles +=
          (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      });
      setMade({ bike: !!build.bike, rider: !!build.rider });
      setSheet(
        `${Math.round(triangles).toLocaleString('fr-FR')} triangles · ${draws} meshes · vélo ${bikeMs.toFixed(0)} ms · cycliste ${riderMs.toFixed(0)} ms`,
      );
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rider, bike, view, withHead, detail]);

  // A new posture: the rider moves into it
  useEffect(() => {
    stage.current?.rider?.setPosture(posture);
  }, [posture]);

  // Close-ups bring the camera to the head, the wide views take it back
  const close = view in CLOSE_PARTS;
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.camera.position.copy(close ? CLOSE_CAMERA : WIDE_CAMERA);
    s.controls.target.copy(close ? CLOSE_TARGET : WIDE_TARGET);
  }, [close]);

  // The test hook
  useEffect(() => {
    // Where the left hand is, for close-ups of it: the middle of its mesh
    window.__handAt = () => {
      const bone = stage.current?.rider?.object.children.find(
        (child) => child instanceof THREE.Bone && child.name === 'handL',
      );
      const mesh = bone?.children.find((child) => child.visible);
      if (!mesh) return null;
      const box = new THREE.Box3().setFromObject(mesh);
      return box.getCenter(new THREE.Vector3()).toArray();
    };
    window.__garageStats = () => {
      const stats: Record<string, number> = {};
      stage.current?.holder.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || !child.visible) return;
        const g = child.geometry;
        const name = child.name || child.parent?.name || 'mesh';
        stats[name] =
          (stats[name] ?? 0) +
          (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      });
      return stats;
    };
    window.__garage = (step) => {
      if (step.rider) setRider((r) => ({ ...r, ...step.rider }));
      if (step.bike) setBike((b) => ({ ...b, ...step.bike }));
      if (step.view) setView(step.view);
      if (step.spin !== undefined) setTurntable(step.spin);
      if (step.pedal !== undefined) setPedal(step.pedal);
      if (step.posture) setPosture(step.posture);
      if (step.detail) setDetail(step.detail);
      if (step.withHead !== undefined) setWithHead(step.withHead);
      live.current.crank = step.crank ?? null;
      const s = stage.current;
      if (s && step.camera) s.camera.position.set(...step.camera);
      if (s && step.target) s.controls.target.set(...step.target);
    };
    return () => {
      delete window.__garage;
      delete window.__handAt;
      delete window.__garageStats;
    };
  }, []);

  const r = <K extends keyof RiderSpec>(key: K, value: RiderSpec[K]) =>
    setRider((current) => ({ ...current, [key]: value }));
  const b = <K extends keyof BikeSpec>(key: K, value: BikeSpec[K]) =>
    setBike((current) => ({ ...current, [key]: value }));

  return (
    <div className="world-root fixed inset-0 overflow-hidden">
      <canvas ref={canvas} className="absolute inset-0 size-full" />

      <section className="absolute top-4 left-4 grid w-[300px] gap-3 rounded-[18px] bg-[var(--w-panel)] p-4">
        <header className="flex items-start justify-between gap-2">
          <div>
            <p className="w-label">Dev · garage</p>
            <h1 className="w-display text-2xl font-bold">Le garage</h1>
          </div>
          <div className="flex gap-1">
            <WorldButton asChild variant="secondary" size="sm">
              <Link to="/world/catalogue">Modèles</Link>
            </WorldButton>
            <WorldButton asChild variant="secondary" size="sm">
              <Link to="/world/explorer">Île</Link>
            </WorldButton>
          </div>
        </header>
        <Field label="Afficher">
          <Choices<View>
            value={view}
            onChange={setView}
            options={[
              ['both', 'Les deux'],
              ['rider', 'Cycliste'],
              ['bike', 'Vélo'],
              ['face', 'Visage'],
              ['helmet', 'Casque'],
              ['glasses', 'Lunettes'],
            ]}
          />
        </Field>
        {(view === 'helmet' || view === 'glasses') && (
          <label className="flex items-center justify-between text-sm">
            Avec la tête
            <Switch
              aria-label="Avec la tête"
              checked={withHead}
              onCheckedChange={setWithHead}
            />
          </label>
        )}
        <Field label="Détail">
          <Choices
            value={detail}
            onChange={setDetail}
            options={[
              ['full', 'Source'],
              ['high', 'Élevé'],
              ['low', 'Bas'],
              ['game', 'Jeu'],
            ]}
          />
        </Field>
        <label className="flex items-center justify-between text-sm">
          Pédaler
          <Switch
            aria-label="Pédaler"
            checked={pedal}
            onCheckedChange={setPedal}
          />
        </label>
        <Field label="Position">
          <Choices
            value={posture}
            onChange={setPosture}
            options={[
              ['hoods', 'Cocottes'],
              ['tops', 'Haut du cintre'],
              ['aero', 'Aéro'],
              ['climb', 'Danseuse'],
              ['sprint', 'Sprint'],
            ]}
          />
        </Field>
        <Field label={`Cadence : ${cadence} tr/min`}>
          <Slider
            aria-label="Cadence"
            min={40}
            max={130}
            value={cadence}
            onValueChange={setCadence}
          />
        </Field>
        <label className="flex items-center justify-between text-sm">
          Plateau tournant
          <Switch
            aria-label="Plateau tournant"
            checked={turntable}
            onCheckedChange={setTurntable}
          />
        </label>
        <WorldButton
          variant="secondary"
          size="sm"
          onClick={() => {
            const next = shuffle();
            setRider(next.rider);
            setBike(next.bike);
          }}
        >
          Au hasard
        </WorldButton>
        <p className="text-xs leading-relaxed text-[var(--w-mute)]">
          {sheet}
          {!made.rider && (
            <span className="block text-[var(--w-mango)]">
              Le cycliste n'est pas encore construit.
            </span>
          )}
          {!made.bike && (
            <span className="block text-[var(--w-mango)]">
              Le vélo n'est pas encore construit.
            </span>
          )}
        </p>
      </section>

      <aside className="absolute top-4 right-4 bottom-4 flex w-[330px] flex-col gap-3 overflow-y-auto rounded-[18px] bg-[var(--w-panel)] p-4">
        <Choices<'rider' | 'bike'>
          value={tab}
          onChange={setTab}
          options={[
            ['rider', 'Cycliste'],
            ['bike', 'Vélo'],
          ]}
        />
        {tab === 'rider' ? (
          <>
            <Group title="Corps">
              <Field label={`Taille : ${rider.height.toFixed(2)} m`}>
                <Slider
                  aria-label="Taille"
                  min={155}
                  max={195}
                  value={Math.round(rider.height * 100)}
                  onValueChange={(v) => r('height', v / 100)}
                />
              </Field>
              <Field label="Gabarit">
                <Slider
                  aria-label="Gabarit"
                  min={0}
                  max={100}
                  value={Math.round(rider.build * 100)}
                  onValueChange={(v) => r('build', v / 100)}
                />
              </Field>
              <Field label="Peau">
                <Swatches
                  label="Peau"
                  value={rider.skin}
                  colours={SKINS}
                  onChange={(v) => r('skin', v)}
                />
              </Field>
            </Group>
            <Group title="Tête">
              <Field label="Visage">
                <Choices<number>
                  value={rider.face}
                  onChange={(v) => r('face', v)}
                  options={[
                    [0, '1'],
                    [1, '2'],
                    [2, '3'],
                    [3, '4'],
                  ]}
                />
              </Field>
              <Field label="Yeux">
                <Swatches
                  label="Yeux"
                  value={rider.eyes}
                  colours={EYES}
                  onChange={(v) => r('eyes', v)}
                />
              </Field>
              <Field label="Cheveux">
                <Choices
                  value={rider.hair.style}
                  onChange={(style) => r('hair', { ...rider.hair, style })}
                  options={[
                    ['bald', 'Rasé'],
                    ['buzz', 'Très courts'],
                    ['short', 'Courts'],
                    ['messy', 'En bataille'],
                    ['curly', 'Bouclés'],
                    ['ponytail', 'Queue'],
                    ['bun', 'Chignon'],
                    ['long', 'Longs'],
                  ]}
                />
                <Swatches
                  label="Couleur des cheveux"
                  value={rider.hair.colour}
                  colours={HAIRS}
                  onChange={(colour) => r('hair', { ...rider.hair, colour })}
                />
              </Field>
              <Field label="Pilosité">
                <Choices
                  value={rider.facialHair}
                  onChange={(v) => r('facialHair', v)}
                  options={[
                    ['none', 'Aucune'],
                    ['stubble', 'Barbe de 3 jours'],
                    ['moustache', 'Moustache'],
                    ['beard', 'Barbe'],
                  ]}
                />
              </Field>
            </Group>
            <Group title="Casque et lunettes">
              <Choices
                value={rider.helmet.style}
                onChange={(style) => r('helmet', { ...rider.helmet, style })}
                options={[
                  ['road', 'Route'],
                  ['aero', 'Aéro'],
                  ['classic', 'Casquette'],
                  ['none', 'Sans'],
                ]}
              />
              <Swatches
                label="Casque"
                value={rider.helmet.colour}
                onChange={(colour) => r('helmet', { ...rider.helmet, colour })}
              />
              <Swatches
                label="Casque, détails"
                value={rider.helmet.accent}
                onChange={(accent) => r('helmet', { ...rider.helmet, accent })}
              />
              <Choices
                value={rider.glasses.style}
                onChange={(style) => r('glasses', { ...rider.glasses, style })}
                options={[
                  ['none', 'Sans'],
                  ['wrap', 'Enveloppantes'],
                  ['round', 'Rondes'],
                  ['shield', 'Masque'],
                ]}
              />
              <Swatches
                label="Monture"
                value={rider.glasses.frame}
                onChange={(frame) => r('glasses', { ...rider.glasses, frame })}
              />
              <Swatches
                label="Verres"
                value={rider.glasses.lens}
                colours={[
                  0x3a8fd8, 0xd8603a, 0x2b2b30, 0x9b5fd8, 0x4cffa9, 0xf1c232,
                ]}
                onChange={(lens) => r('glasses', { ...rider.glasses, lens })}
              />
            </Group>
            <Group title="Maillot">
              <Choices
                value={rider.jersey.pattern}
                onChange={(pattern) =>
                  r('jersey', { ...rider.jersey, pattern })
                }
                options={[
                  ['plain', 'Uni'],
                  ['band', 'Bande'],
                  ['stripes', 'Rayures'],
                  ['hoops', 'Cerceaux'],
                  ['sash', 'Écharpe'],
                  ['gradient', 'Dégradé'],
                  ['dots', 'Pois'],
                  ['panels', 'Panneaux'],
                ]}
              />
              <Swatches
                label="Maillot, principal"
                value={rider.jersey.primary}
                onChange={(primary) =>
                  r('jersey', { ...rider.jersey, primary })
                }
              />
              <Swatches
                label="Maillot, second"
                value={rider.jersey.secondary}
                onChange={(secondary) =>
                  r('jersey', { ...rider.jersey, secondary })
                }
              />
              <Swatches
                label="Maillot, détails"
                value={rider.jersey.accent}
                onChange={(accent) => r('jersey', { ...rider.jersey, accent })}
              />
              <label className="flex items-center justify-between text-sm">
                Manches longues
                <Switch
                  aria-label="Manches longues"
                  checked={rider.jersey.long}
                  onCheckedChange={(long) =>
                    r('jersey', { ...rider.jersey, long })
                  }
                />
              </label>
            </Group>
            <Group title="Cuissard">
              <Choices
                value={rider.shorts.style}
                onChange={(style) => r('shorts', { ...rider.shorts, style })}
                options={[
                  ['bib', 'À bretelles'],
                  ['shorts', 'Court'],
                  ['knickers', 'Corsaire'],
                ]}
              />
              <Swatches
                label="Cuissard"
                value={rider.shorts.colour}
                onChange={(colour) => r('shorts', { ...rider.shorts, colour })}
              />
              <Swatches
                label="Cuissard, détails"
                value={rider.shorts.accent}
                onChange={(accent) => r('shorts', { ...rider.shorts, accent })}
              />
            </Group>
            <Group title="Chaussettes et chaussures">
              <Choices
                value={rider.socks.length}
                onChange={(length) => r('socks', { ...rider.socks, length })}
                options={[
                  ['low', 'Basses'],
                  ['mid', 'Mi-hautes'],
                  ['high', 'Hautes'],
                ]}
              />
              <Swatches
                label="Chaussettes"
                value={rider.socks.colour}
                onChange={(colour) => r('socks', { ...rider.socks, colour })}
              />
              <Swatches
                label="Chaussettes, détails"
                value={rider.socks.accent}
                onChange={(accent) => r('socks', { ...rider.socks, accent })}
              />
              <Swatches
                label="Chaussures"
                value={rider.shoes.colour}
                onChange={(colour) => r('shoes', { ...rider.shoes, colour })}
              />
              <Swatches
                label="Chaussures, détails"
                value={rider.shoes.accent}
                onChange={(accent) => r('shoes', { ...rider.shoes, accent })}
              />
              <Swatches
                label="Semelle"
                value={rider.shoes.sole}
                colours={[0x16171c, 0xf6f4ee, 0x8a5a3c]}
                onChange={(sole) => r('shoes', { ...rider.shoes, sole })}
              />
            </Group>
            <Group title="Gants">
              <label className="flex items-center justify-between text-sm">
                Gants
                <Switch
                  aria-label="Gants"
                  checked={!!rider.gloves}
                  onCheckedChange={(on) =>
                    r('gloves', on ? { colour: 0x16171c } : null)
                  }
                />
              </label>
              {rider.gloves && (
                <Swatches
                  label="Gants"
                  value={rider.gloves.colour}
                  onChange={(colour) => r('gloves', { colour })}
                />
              )}
            </Group>
          </>
        ) : (
          <>
            <Group title="Cadre">
              <Choices
                value={bike.frame}
                onChange={(v) => b('frame', v)}
                options={[
                  ['aero', 'Aéro'],
                  ['climber', 'Grimpeur'],
                  ['endurance', 'Endurance'],
                  ['classic', 'Acier'],
                  ['gravel', 'Gravel'],
                ]}
              />
              <Choices
                value={bike.size}
                onChange={(v) => b('size', v)}
                options={[
                  ['S', 'S'],
                  ['M', 'M'],
                  ['L', 'L'],
                ]}
              />
              <Swatches
                label="Cadre"
                value={bike.frameColour}
                onChange={(v) => b('frameColour', v)}
              />
              <Swatches
                label="Cadre, détails"
                value={bike.accent}
                onChange={(v) => b('accent', v)}
              />
              <Field
                label={`Finition : ${bike.gloss < 0.4 ? 'mate' : bike.gloss < 0.75 ? 'satinée' : 'brillante'}`}
              >
                <Slider
                  aria-label="Finition"
                  min={0}
                  max={100}
                  value={Math.round(bike.gloss * 100)}
                  onValueChange={(v) => b('gloss', v / 100)}
                />
              </Field>
            </Group>
            <Group title="Roues">
              <Choices
                value={bike.wheels}
                onChange={(v) => b('wheels', v)}
                options={[
                  ['shallow', 'Basses'],
                  ['mid', 'Mi-hautes'],
                  ['deep', 'Hautes'],
                  ['disc', 'Lenticulaire'],
                  ['spoked', 'Rayons'],
                ]}
              />
              <Swatches
                label="Jantes"
                value={bike.rimColour}
                colours={[0x1c1d22, 0xc9ccd1, 0xf6f4ee, 0x8a5a3c]}
                onChange={(v) => b('rimColour', v)}
              />
            </Group>
            <Group title="Pneus">
              <Choices
                value={bike.tyre}
                onChange={(v) => b('tyre', v)}
                options={[
                  ['slick', 'Lisses'],
                  ['file', 'Limés'],
                  ['tread', 'Sculptés'],
                  ['gravel', 'Gravel'],
                ]}
              />
              <Field label={`Largeur : ${bike.tyreWidth} mm`}>
                <Slider
                  aria-label="Largeur des pneus"
                  min={23}
                  max={45}
                  value={bike.tyreWidth}
                  onValueChange={(v) => b('tyreWidth', v)}
                />
              </Field>
              <label className="flex items-center justify-between text-sm">
                Flancs beiges
                <Switch
                  aria-label="Flancs beiges"
                  checked={bike.tanWall}
                  onCheckedChange={(v) => b('tanWall', v)}
                />
              </label>
            </Group>
            <Group title="Poste de pilotage">
              <Field label="Guidoline">
                <Swatches
                  label="Guidoline"
                  value={bike.barTape}
                  onChange={(v) => b('barTape', v)}
                />
              </Field>
              <Field label="Selle">
                <Swatches
                  label="Selle"
                  value={bike.saddle}
                  colours={[0x1c1d22, 0xf6f4ee, 0x8a5a3c, 0xe2432f, 0x13205f]}
                  onChange={(v) => b('saddle', v)}
                />
              </Field>
            </Group>
          </>
        )}
      </aside>
    </div>
  );
}
