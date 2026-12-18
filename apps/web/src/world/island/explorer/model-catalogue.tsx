import { cn } from '@/utils/shadcn';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { RiderModel } from '../../scene/rider-model';
import { type Light, SUN } from '../../settings';
import { Segmented, Switch, WorldButton } from '../../ui/kit';
import '../../world.css';
import {
  type CatalogueEntry,
  FAMILY_LABELS,
  buildCatalogue,
  measure,
  onCatalogueUpdate,
} from '../render/catalogue';
import { PostProcessing } from '../render/post';
import { islandUniforms } from '../render/shared';
import { SKY, skyDome, tintSky } from '../render/sky';

type View = 'near' | 'far' | 'row';

/** m between models in a row */
const ROW_GAP = 1.6;

/**
 * Dev-only model catalogue: every model of the island, one at a time or a
 * family in a row, under the island's own light. The models come from the
 * functions the island is built with, so an edit shows here and on the
 * island alike (Vite reloads both).
 */
export default function ModelCatalogue() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [entries, setEntries] = useState(buildCatalogue);
  // An edit of a model's code rebuilds the catalogue in place, no reload
  useEffect(() => onCatalogueUpdate((build) => setEntries(build())), []);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('model') ?? entries[0].id;
  const selected = entries.find((e) => e.id === selectedId) ?? entries[0];
  const [view, setView] = useState<View>('near');
  const [wireframe, setWireframe] = useState(false);
  const [wind, setWind] = useState(true);
  const [turntable, setTurntable] = useState(false);
  const [scale, setScale] = useState(true);
  const [light, setLight] = useState<Light>('afternoon');
  const [sheet, setSheet] = useState({ triangles: 0, vertices: 0, size: '' });
  const stage = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    post: PostProcessing;
    sun: THREE.DirectionalLight;
    fill: THREE.HemisphereLight;
    holder: THREE.Group;
  } | null>(null);
  const spin = useRef(turntable);
  spin.current = turntable;

  // The stage: the island's sky, sun, haze and finish, a disc of meadow
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const renderer = new THREE.WebGLRenderer({
      canvas: element,
      antialias: true,
    });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const scene = new THREE.Scene();
    scene.background = SKY.horizon.clone();
    // The island's haze: the meadow fades into the horizon, no edge
    scene.fog = new THREE.Fog(SKY.horizon.clone(), 300, 2500);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 20000);
    camera.position.set(8, 5, 12);
    const controls = new OrbitControls(camera, element);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.495;
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.05;
    const fill = new THREE.HemisphereLight(0xd6ecff, 0x56663a, 1.15);
    scene.add(sun, sun.target, fill, skyDome(10000));
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(3000, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color().setHex(0x7cb444, THREE.SRGBColorSpace),
        roughness: 1,
      }),
    );
    ground.receiveShadow = true;
    scene.add(ground);
    const holder = new THREE.Group();
    scene.add(holder);
    const post = new PostProcessing(renderer, scene, camera);
    stage.current = {
      renderer,
      scene,
      camera,
      controls,
      post,
      sun,
      fill,
      holder,
    };

    const resize = () => {
      renderer.setSize(element.clientWidth, element.clientHeight, false);
      post.setSize(element.clientWidth, element.clientHeight);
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
      islandUniforms.uTime.value += dt;
      if (spin.current) holder.rotation.y += dt * 0.4;
      controls.update();
      post.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      post.dispose();
      renderer.dispose();
      stage.current = null;
    };
  }, []);

  // The light: the same three times of day as the ride
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const { azimuth, elevation } = SUN[light];
    const direction = new THREE.Vector3(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation),
    );
    islandUniforms.uSunDirection.value.copy(direction);
    tintSky(elevation);
    (s.scene.background as THREE.Color).copy(SKY.horizon);
    (s.scene.fog as THREE.Fog).color.copy(SKY.horizon);
    s.fill.color.copy(SKY.zenith).lerp(new THREE.Color(0xffffff), 0.55);
    const low = 1 - Math.min(1, Math.max(0, (elevation - 0.06) / 0.6));
    s.sun.color.setHSL(0.085 - low * 0.03, 0.55 + low * 0.4, 0.93 - low * 0.2);
    s.sun.intensity = 2.5 - low * 0.7;
    s.sun.position.copy(direction).multiplyScalar(60);
  }, [light]);

  useEffect(() => {
    islandUniforms.uWind.value = wind ? 1 : 0;
    return () => {
      islandUniforms.uWind.value = 1;
    };
  }, [wind]);

  // The model(s) on the stage, framed
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.holder.clear();
    s.holder.rotation.set(0, 0, 0);
    const shown: THREE.Object3D[] =
      view === 'row'
        ? entries
            .filter((e) => e.id.split('_')[0] === selected.id.split('_')[0])
            .map((e) => e.near())
        : [view === 'far' && selected.far ? selected.far() : selected.near()];
    let x = 0;
    for (const model of shown) {
      const size = new THREE.Box3()
        .setFromObject(model)
        .getSize(new THREE.Vector3());
      model.position.x = x + size.x / 2;
      x += size.x + ROW_GAP;
      s.holder.add(model);
    }
    // Centre the row on the origin
    for (const model of shown) model.position.x -= (x - ROW_GAP) / 2;
    if (scale && selected.family !== 'riders') {
      // A rider beside it, for scale
      const rider = new RiderModel();
      const box = new THREE.Box3().setFromObject(s.holder);
      rider.object.position.set(box.min.x - 1.5, 0, box.max.z + 1);
      rider.object.rotation.y = -Math.PI / 2;
      s.holder.add(rider.object);
    }
    s.holder.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];
      for (const material of materials)
        if ('wireframe' in material)
          (material as THREE.MeshStandardMaterial).wireframe = wireframe;
    });
    // Frame it: the whole bounding sphere in view
    const sphere = new THREE.Box3()
      .setFromObject(s.holder)
      .getBoundingSphere(new THREE.Sphere());
    const distance =
      (sphere.radius / Math.sin((s.camera.fov * Math.PI) / 360)) * 1.1;
    const direction = s.camera.position
      .clone()
      .sub(s.controls.target)
      .normalize();
    if (direction.y < 0.15) direction.set(0.55, 0.35, 0.75).normalize();
    s.controls.target.copy(sphere.center);
    s.camera.position.copy(sphere.center).addScaledVector(direction, distance);
    // Shadows sized to the model
    const shadow = s.sun.shadow.camera;
    const r = Math.max(4, sphere.radius * 1.4);
    shadow.left = -r;
    shadow.right = r;
    shadow.top = r;
    shadow.bottom = -r;
    shadow.far = 200;
    shadow.updateProjectionMatrix();
    s.sun.target.position.copy(sphere.center);
    s.sun.position
      .copy(sphere.center)
      .add(islandUniforms.uSunDirection.value.clone().multiplyScalar(60));

    // The sheet describes the selected model, whatever the view
    const m = measure(
      view === 'far' && selected.far ? selected.far() : selected.near(),
    );
    setSheet({
      triangles: m.triangles,
      vertices: m.vertices,
      size: `${m.size.x.toFixed(1)} × ${m.size.y.toFixed(1)} × ${m.size.z.toFixed(1)} m`,
    });
  }, [entries, selected, view, wireframe, scale]);

  const families = useMemo(() => {
    const groups = new Map<string, CatalogueEntry[]>();
    for (const entry of entries)
      groups.set(entry.family, [...(groups.get(entry.family) ?? []), entry]);
    return [...groups];
  }, [entries]);

  const select = (id: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('model', id);
        return next;
      },
      { replace: true },
    );

  // ← → walk the list
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const i = entries.findIndex((e) => e.id === selected.id);
      const next =
        entries[
          (i + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) %
            entries.length
        ];
      select(next.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="world-root fixed inset-0 overflow-hidden">
      <canvas ref={canvas} className="absolute inset-0 size-full" />

      <aside className="absolute top-4 bottom-4 left-4 flex w-[300px] flex-col gap-3 overflow-y-auto rounded-[18px] bg-[var(--w-panel)] p-4">
        <header className="flex items-start justify-between gap-2">
          <div>
            <p className="w-label">Dev · catalogue</p>
            <h1 className="w-display text-2xl font-bold">Les modèles</h1>
          </div>
          <div className="flex gap-1">
            <WorldButton asChild variant="secondary" size="sm">
              <Link to="/world/garage">Garage</Link>
            </WorldButton>
            <WorldButton asChild variant="secondary" size="sm">
              <Link to="/world/explorer">Île</Link>
            </WorldButton>
          </div>
        </header>
        {families.map(([family, list]) => (
          <section key={family} className="grid gap-1">
            <p className="w-label mt-2">{FAMILY_LABELS[family] ?? family}</p>
            {list.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => select(entry.id)}
                className={cn(
                  'rounded-[10px] px-3 py-1.5 text-left text-sm transition-colors hover:bg-[var(--w-surface-2)]',
                  entry.id === selected.id
                    ? 'bg-[var(--w-surface)] font-semibold text-white'
                    : 'text-[var(--w-mute)]',
                )}
              >
                {entry.id.replace(/_/g, ' ')}
              </button>
            ))}
          </section>
        ))}
        <p className="mt-auto pt-3 text-xs leading-relaxed text-[var(--w-mute)]">
          Glisser pour tourner, molette pour zoomer, clic droit pour décaler. ↑
          ↓ pour passer d'un modèle à l'autre.
        </p>
      </aside>

      <section className="absolute top-4 right-4 grid w-[280px] gap-3 rounded-[18px] bg-[var(--w-panel)] p-4">
        <div>
          <p className="w-label">
            {FAMILY_LABELS[selected.family] ?? selected.family}
          </p>
          <h2 className="w-display text-xl font-bold">
            {selected.id.replace(/_/g, ' ')}
          </h2>
          <dl className="mt-2 grid grid-cols-2 gap-1 text-xs tabular-nums text-[var(--w-text-soft)]">
            <dt className="text-[var(--w-mute)]">Triangles</dt>
            <dd>{sheet.triangles.toLocaleString('fr-FR')}</dd>
            <dt className="text-[var(--w-mute)]">Sommets</dt>
            <dd>{sheet.vertices.toLocaleString('fr-FR')}</dd>
            <dt className="text-[var(--w-mute)]">Taille</dt>
            <dd>{sheet.size}</dd>
          </dl>
        </div>
        <Segmented<View>
          aria-label="Vue"
          value={view}
          onValueChange={setView}
          options={[
            { value: 'near', label: 'Proche' },
            { value: 'far', label: 'Lointain' },
            { value: 'row', label: 'Variantes' },
          ]}
        />
        {view === 'far' && !selected.far && (
          <p className="text-xs text-[var(--w-mango)]">
            Ce modèle n'a pas de version lointaine : c'est le même de près et de
            loin.
          </p>
        )}
        <Segmented<Light>
          aria-label="Lumière"
          value={light}
          onValueChange={setLight}
          options={[
            { value: 'morning', label: 'Matin' },
            { value: 'afternoon', label: 'Après-midi' },
            { value: 'evening', label: 'Soir' },
          ]}
        />
        {(
          [
            ['Fil de fer', wireframe, setWireframe],
            ['Vent', wind, setWind],
            ['Plateau tournant', turntable, setTurntable],
            ["Cycliste à l'échelle", scale, setScale],
          ] as const
        ).map(([label, value, set]) => (
          <label
            key={label}
            className="flex items-center justify-between text-sm"
          >
            {label}
            <Switch aria-label={label} checked={value} onCheckedChange={set} />
          </label>
        ))}
      </section>
    </div>
  );
}
