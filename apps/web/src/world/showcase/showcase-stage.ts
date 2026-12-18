import * as THREE from 'three';

import type { Surroundings } from '../ambience';
import { raceArch } from '../island/render/arches';
import { installAtmosphere } from '../island/render/atmosphere';
import { colSign, kmStone } from '../island/render/buildings';
import { type Patch, grassCarpet } from '../island/render/grass-field';
import { buildKit } from '../island/render/kit';
import {
  ROAD_LIFT,
  roadMaterial,
  roadRibbon,
} from '../island/render/road-mesh';
import { islandUniforms } from '../island/render/shared';
import { SKY, skyDome, tintSky } from '../island/render/sky';
import { buildingSet } from '../island/render/structures';
import { groundColour, terrainMaterial } from '../island/render/terrain-mesh';
import { ROAD_HALF_WIDTH } from '../island/roads';
import { type Pace, breath, pacer } from '../pace';
import type { RiderLook } from '../rider/look';
import { fbm, noise2d, rng, smoothstep } from '../scene/random';
import { warmScene } from '../scene/warm';
import { WorldRider } from '../scene/world-rider';
import type { RiderView, WorldView } from '../scene/world-view';

/**
 * The menu's stage: a small world made for it, the same for everyone, and
 * light enough for any machine that draws 3D. A bend of a mountain road a
 * couple of kilometres from a col, its KOM arch a little way up, a meadow
 * of grass and flowers, firs on the slope above, a valley below and a ring
 * of peaks in the haze. The rider waits on the road, the camera circling.
 *
 * Axes as the island's: x east, z south. The road climbs eastwards along
 * the mountainside, the slope rising to the north, the valley to the south.
 */

/** The road's centreline across the scene */
const roadZ = (x: number) => 14 * Math.sin(x / 70) - 0.0006 * x * x;
const roadY = (x: number) => 0.065 * x;
/** Where the rider waits on it, m along x */
const RIDER_X = 0;
/** How far the fine ground reaches, m from the rider */
const FINE = 230;

const detail = noise2d(31);
const peaks = noise2d(57);

/** The mountainside and the road's bed, near */
function nearHeight(x: number, z: number) {
  const off = z - roadZ(x);
  const road = roadY(x);
  // Uphill to the north at 30 %, downhill to the south at 40 % into the
  // valley, a little relief all over
  const up = Math.max(0, -off - 6) * 0.3;
  const down = Math.min(1, Math.max(0, off - 6) / 70);
  const fall = down * down * (3 - 2 * down) * 48 + Math.max(0, off - 76) * 0.03;
  const bumps =
    fbm(detail, x / 40, z / 40, 3) * 2.2 * smoothstep(8, 20, Math.abs(off));
  return road - 0.12 + up - fall + bumps;
}

/** The peaks all round, far: a ring of summits in the haze */
function farHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  // Towards the valley's mouth (south) the peaks stand back and lower
  const south = smoothstep(0.1, 0.9, Math.sin(angle));
  const from = 1100 + south * 900;
  const rise = smoothstep(from, from + 1100, r);
  // Sharp crests: ridged noise, summits and cols along them
  const ridged = 1 - Math.abs(fbm(peaks, x / 900, z / 900, 4));
  const crest = 1 - Math.abs(fbm(peaks, x / 340 + 9, z / 340, 3));
  const ridge = 200 + 420 * ridged * ridged + 110 * crest * crest;
  return -40 + rise * ridge * (1 - 0.5 * south);
}

/** Woods in patches across the valley and up the lower slopes, 0 to 1 */
const grove = (x: number, z: number) =>
  smoothstep(-0.02, 0.22, fbm(detail, x / 260 + 5, z / 260, 3));

/**
 * The little town across the valley, perched on its knoll as the island's
 * villages are: a little below the road, seen over the meadow's edge
 */
const TOWN = { x: -112, z: 156, radius: 48, y: -16 };

const baseHeight = (x: number, z: number) => {
  const r = Math.hypot(x, z);
  const w = smoothstep(FINE - 70, FINE, r);
  return w > 0
    ? nearHeight(x, z) * (1 - w) +
        Math.max(nearHeight(x, z), farHeight(x, z)) * w
    : nearHeight(x, z);
};

const height = (x: number, z: number) => {
  const d = Math.hypot(x - TOWN.x, z - TOWN.z);
  const h = baseHeight(x, z);
  if (d > TOWN.radius * 2.4) return h;
  // Level on top, its flanks falling away to the valley
  const w = 1 - smoothstep(TOWN.radius * 0.85, TOWN.radius * 2.4, d);
  return h + (TOWN.y - h) * w * w * (3 - 2 * w);
};

/**
 * The town: a street of houses across the valley, a church on its little
 * square, plane trees along it; laid once from a fixed seed
 */
function town() {
  const random = rng(777);
  const out = new Map<string, THREE.Matrix4[]>();
  const put = (
    model: string,
    x: number,
    z: number,
    turn: number,
    scale = 1,
  ) => {
    const list = out.get(model) ?? [];
    list.push(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, height(x, z), z),
        new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          turn,
        ),
        new THREE.Vector3(scale, scale, scale),
      ),
    );
    out.set(model, list);
  };
  // The street runs east-west, houses both sides facing it
  for (let i = 0; i < 9; i += 1)
    for (const side of [-1, 1]) {
      if (random() < 0.15) continue;
      const x = TOWN.x - 44 + i * 11 + (random() - 0.5) * 2;
      const z = TOWN.z + side * (9 + random() * 2);
      // The square, in front of the church
      if (Math.abs(x - TOWN.x) < 9 && side < 0) continue;
      put(
        random() < 0.45
          ? `Row_${Math.floor(random() * 16)}`
          : `House_${Math.floor(random() * 14)}`,
        x,
        z,
        side > 0 ? Math.PI : 0,
      );
    }
  // A looser row behind
  for (let i = 0; i < 7; i += 1) {
    const side = random() < 0.5 ? -1 : 1;
    const x = TOWN.x - 34 + i * 11 + (random() - 0.5) * 4;
    const z = TOWN.z + side * (26 + random() * 4);
    put(`House_${Math.floor(random() * 14)}`, x, z, side > 0 ? Math.PI : 0);
  }
  put('Church', TOWN.x, TOWN.z - 16, 0);
  // Trees along the street
  for (let i = 0; i < 10; i += 1)
    put(
      `Broadleaf_${i % 3}`,
      TOWN.x - 48 + i * 10.5,
      TOWN.z + (i % 2 ? 4.5 : -4.5),
      random() * 6,
      0.7,
    );
  return out;
}

const cover = (rock: number, wood: number, alpine: number) => ({
  wood,
  trees: 'fir' as const,
  scrub: 0,
  rock,
  alpine,
  sand: 0,
  moisture: 0.2,
  stream: 300,
});

/** A patch of ground: the island's own material, painted per vertex */
async function groundMesh(
  material: THREE.Material,
  build: (put: (x: number, z: number) => number) => Promise<number[]>,
  step: number,
) {
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const surfaces: number[] = [];
  const colour = new THREE.Color();
  const put = (x: number, z: number) => {
    const h = height(x, z);
    const nx = height(x - step, z) - height(x + step, z);
    const nz = height(x, z - step) - height(x, z + step);
    const l = Math.hypot(nx, 2 * step, nz);
    positions.push(x, h, z);
    normals.push(nx / l, (2 * step) / l, nz / l);
    const slope = Math.hypot(nx, nz) / (2 * step);
    const jitter = Math.abs(
      (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1,
    );
    const r = Math.hypot(x, z);
    const wood = Math.max(
      smoothstep(8, 30, roadZ(x) - z) * 0.5,
      grove(x, z) * smoothstep(FINE * 0.6, FINE, r) * (h < 300 ? 1 : 0),
    );
    groundColour(
      colour,
      h + 150,
      0.5,
      cover(
        smoothstep(0.6, 1, slope),
        wood,
        0.1 + 0.9 * smoothstep(120, 420, h),
      ),
      0,
      jitter,
    );
    colours.push(colour.r, colour.g, colour.b);
    surfaces.push(1 - wood * 0.6, wood * 0.6, 0);
    return positions.length / 3 - 1;
  };
  const indices = await build(put);
  const count = positions.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setAttribute(
    'surface',
    new THREE.Float32BufferAttribute(surfaces, 3),
  );
  geometry.setAttribute(
    'farm',
    new THREE.Float32BufferAttribute(new Float32Array(count), 1),
  );
  geometry.setAttribute(
    'coarse',
    new THREE.Float32BufferAttribute(
      positions.filter((_, i) => i % 3 === 1),
      1,
    ),
  );
  geometry.setAttribute(
    'coarseNormal',
    new THREE.Float32BufferAttribute(normals, 3),
  );
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** The fine ground round the rider: a square grid */
function nearGround(material: THREE.Material, pace: Pace) {
  const step = 2;
  const n = Math.round((FINE * 2) / step) + 1;
  return groundMesh(
    material,
    async (put) => {
      for (let j = 0; j < n; j += 1) {
        for (let i = 0; i < n; i += 1) put(-FINE + i * step, -FINE + j * step);
        await pace();
      }
      const indices: number[] = [];
      for (let j = 0; j + 1 < n; j += 1)
        for (let i = 0; i + 1 < n; i += 1) {
          const a = j * n + i;
          indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
        }
      return indices;
    },
    step,
  );
}

/** The ring of mountains beyond, coarse: polar, from the fine ground out */
function farGround(material: THREE.Material, pace: Pace) {
  const rings = 40;
  const spokes = 160;
  return groundMesh(
    material,
    async (put) => {
      for (let r = 0; r <= rings; r += 1) {
        const radius = (FINE - 40) * Math.pow(4200 / (FINE - 40), r / rings);
        for (let s = 0; s < spokes; s += 1) {
          const a = (s / spokes) * Math.PI * 2;
          put(Math.cos(a) * radius, Math.sin(a) * radius);
        }
        await pace();
      }
      const indices: number[] = [];
      for (let r = 0; r < rings; r += 1)
        for (let s = 0; s < spokes; s += 1) {
          const a = r * spokes + s;
          const b = r * spokes + ((s + 1) % spokes);
          indices.push(a, b, a + spokes, b, b + spokes, a + spokes);
        }
      return indices;
    },
    30,
  );
}

/** What grows where, placed once from a fixed seed */
async function planting(pace: Pace) {
  const random = rng(4242);
  const out = new Map<string, THREE.Matrix4[]>();
  const put = (
    model: string,
    x: number,
    z: number,
    scale: number,
    sink = 0,
  ) => {
    // Nothing wild grows in the town: its gardens are its own
    if (Math.hypot(x - TOWN.x, z - TOWN.z) < TOWN.radius * 1.2) return;
    const list = out.get(model) ?? [];
    list.push(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, height(x, z) - sink, z),
        new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          random() * Math.PI * 2,
        ),
        new THREE.Vector3(scale, scale, scale),
      ),
    );
    out.set(model, list);
  };
  const pick = (base: string) => `${base}_${Math.floor(random() * 4)}`;
  // Firs up the slope, thicker the higher, a few broadleaves lower down
  for (let k = 0; k < 900; k += 1) {
    if (k % 128 === 127) await pace();
    const x = (random() - 0.5) * 2 * FINE;
    const z = roadZ(x) - 9 - random() * (FINE - 20);
    if (Math.hypot(x, z) > FINE - 10) continue;
    const off = roadZ(x) - z;
    if (random() > smoothstep(6, 60, off) * 0.9 + 0.05) continue;
    put(
      off < 30 && random() < 0.35 ? pick('Broadleaf') : pick('Pine'),
      x,
      z,
      0.8 + random() * 0.6,
      0.1,
    );
  }
  // Across the valley, a few groves on the lower slopes
  for (let k = 0; k < 500; k += 1) {
    if (k % 128 === 127) await pace();
    const x = (random() - 0.5) * 2 * FINE;
    const z = roadZ(x) + 30 + random() * (FINE - 30);
    if (Math.hypot(x, z) > FINE - 10) continue;
    if (fbm(detail, x / 60, z / 60, 2) < 0.1) continue;
    put(
      random() < 0.6 ? pick('Pine') : pick('Broadleaf'),
      x,
      z,
      0.8 + random() * 0.5,
      0.1,
    );
  }
  // Firs far up the mountains all round, under the tree line
  for (let k = 0; k < 6000; k += 1) {
    if (k % 128 === 127) await pace();
    const a = random() * Math.PI * 2;
    const r = FINE + Math.pow(random(), 1.3) * 2200;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = height(x, z);
    if (h > 320 || h < -30) continue;
    // Not on the crags
    const e = 6;
    const steep =
      Math.hypot(
        height(x + e, z) - height(x - e, z),
        height(x, z + e) - height(x, z - e),
      ) /
      (2 * e);
    if (steep > 0.75) continue;
    put(pick('Pine'), x, z, 1.1 + random() * 0.6, 0.2);
  }
  // Woods across the valley floor and up the lower slopes, in patches
  for (let k = 0; k < 14000; k += 1) {
    if (k % 128 === 127) await pace();
    const a = random() * Math.PI * 2;
    const r = FINE * 0.7 + Math.pow(random(), 1.4) * 2000;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.hypot(x, z) < FINE - 10 && z < roadZ(x) + 25) continue;
    if (random() > grove(x, z)) continue;
    const h = height(x, z);
    if (h > 300) continue;
    put(
      h < 40 && random() < 0.55 ? pick('Broadleaf') : pick('Pine'),
      x,
      z,
      1 + random() * 0.6,
      0.2,
    );
  }
  // The meadow by the road: grass, flowers, bushes and stones, thick near
  // the rider where the camera passes, never on the tarmac
  for (let k = 0; k < 5200; k += 1) {
    if (k % 128 === 127) await pace();
    const x = (random() - 0.5) * 120;
    const z = roadZ(x) + (random() - 0.5) * 70;
    const off = Math.abs(z - roadZ(x));
    if (off < ROAD_HALF_WIDTH + 1.4) continue;
    const near = Math.hypot(x - RIDER_X, z - roadZ(RIDER_X));
    if (random() > 1 - smoothstep(8, 60, near) * 0.8) continue;
    // Kept low by the road, where the camera passes: no wall of stems
    const short = 0.45 + 0.4 * smoothstep(6, 14, off);
    const r = random();
    // The valley side kept low: the view down to the town stays open
    const valley = z > roadZ(x);
    if (r < 0.55)
      put(
        pick('Meadow'),
        x,
        z,
        short * (valley ? 0.6 : 1) * (0.8 + random() * 0.4),
      );
    else if (r < 0.88) put(pick('Flowers'), x, z, 0.8 + random() * 0.4);
    else if (valley) continue;
    else if (r < 0.96) put(pick('Rock'), x, z, 0.4 + random() * 0.6, 0.15);
    else if (off > 8) put(pick('Bush'), x, z, 0.7 + random() * 0.4);
  }
  return out;
}

/** Tufts of grass from the road's shoulder out, thick by the rider */
async function grassPatches(pace: Pace): Promise<Patch[]> {
  const random = rng(99);
  const out: Patch[] = [];
  const step = 0.85;
  for (let x = -55; x < 55; x += step) {
    await pace();
    for (let o = -38; o < 38; o += step) {
      const px = x + (random() - 0.5) * step * 0.6;
      const off = o + (random() - 0.5) * step * 0.6;
      // Up to the shoulder's edge, the blades leaning over it
      if (Math.abs(off) < ROAD_HALF_WIDTH + 1.05) continue;
      const pz = roadZ(px) + off;
      const d = Math.hypot(px, pz - roadZ(0));
      if (d > 55 || random() > 1 - smoothstep(30, 55, d)) continue;
      const jitter = random();
      out.push({
        x: px,
        y: height(px, pz) - 0.02,
        z: pz,
        turn: random() * Math.PI * 2,
        height: 0.2 + random() * 0.12,
        r: 0.2 + jitter * 0.06,
        g: 0.42 + jitter * 0.08,
        b: 0.1,
      });
    }
  }
  return out;
}

const MODELS = new Set(
  ['Pine', 'Broadleaf', 'Meadow', 'Flowers', 'Rock', 'Bush'].flatMap((base) =>
    [0, 1, 2, 3].map((v) => `${base}_${v}`),
  ),
);

export class ShowcaseStage implements WorldView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.3, 9000);
  private readonly sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
  private readonly fill = new THREE.HemisphereLight(0xd6ecff, 0x56663a, 1.15);
  private readonly fog = new THREE.FogExp2(SKY.horizon.getHex(), 0.00032);
  private rider!: WorldRider;
  /** The last look asked for: a slower one before it is let go */
  private asked = 0;
  private gone = false;
  private pose!: { x: number; y: number; z: number; heading: number };
  private orbit = 0.6;
  /** Set from the console in development: a fixed camera, for reviews */
  view: {
    position: [number, number, number];
    look: [number, number, number];
  } | null = null;
  fps = 60;

  /**
   * The stage, built in short turns: the loading screen's logo goes on
   * opening while the ground is laid and planted
   */
  static async create(
    canvas: HTMLCanvasElement,
    look: RiderLook,
    pixelRatio = 1.5,
  ) {
    const stage = new ShowcaseStage(canvas, pixelRatio);
    await stage.build(look, pacer());
    return stage;
  }

  private constructor(canvas: HTMLCanvasElement, pixelRatio: number) {
    installAtmosphere();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatio));
    // Reading a program's log back waits for its link, the page held
    // meanwhile: for development only
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = SKY.horizon.clone();
    this.scene.fog = this.fog;
    this.scene.add(skyDome(8000));

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const box = this.sun.shadow.camera;
    box.left = -45;
    box.right = 45;
    box.top = 45;
    box.bottom = -45;
    box.near = 1;
    box.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.4;
    this.scene.add(this.sun, this.sun.target, this.fill);
  }

  private async build(look: RiderLook, pace: Pace) {
    // The ground: fine round the rider, the mountains coarse beyond
    const parcels = new THREE.DataTexture(
      new Uint8Array(4),
      1,
      1,
      THREE.RGBAFormat,
    );
    parcels.needsUpdate = true;
    const ground = terrainMaterial(parcels);
    this.scene.add(
      await nearGround(ground, pace),
      await farGround(ground, pace),
    );
    await breath();

    // The road, from one side of the scene to the other
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    for (let x = -FINE + 10; x <= FINE - 10; x += 2) {
      xs.push(x);
      ys.push(roadY(x));
      zs.push(roadZ(x));
    }
    const road = new THREE.Mesh(roadRibbon(xs, ys, zs), roadMaterial(-2));
    road.receiveShadow = true;
    this.scene.add(road);

    // The KOM arch a little up the road, the km stone and the col's sign
    const along = (x: number, side: number, offset: number) => {
      const tx = 1;
      const tz = (roadZ(x + 1) - roadZ(x - 1)) / 2;
      const l = Math.hypot(tx, tz);
      return {
        x: x - (tz / l) * side * offset,
        z: roadZ(x) + (tx / l) * side * offset,
        heading: Math.atan2(tz / l, tx / l),
      };
    };
    const arch = raceArch(ROAD_HALF_WIDTH * 2 + 3, 'kom');
    const archAt = along(42, 0, 0);
    arch.position.set(archAt.x, roadY(archAt.x), archAt.z);
    arch.rotation.y = Math.PI / 2 - archAt.heading;
    this.scene.add(arch);
    const stoneAt = along(-14, 1, ROAD_HALF_WIDTH + 1);
    const stone = new THREE.Mesh(
      kmStone(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    );
    stone.position.set(stoneAt.x, height(stoneAt.x, stoneAt.z), stoneAt.z);
    stone.rotation.y = Math.PI / 2 - stoneAt.heading;
    stone.castShadow = true;
    this.scene.add(stone);
    const signAt = along(30, 1, ROAD_HALF_WIDTH + 3.5);
    const sign = colSign('Col du Pic', 660);
    sign.position.set(signAt.x, height(signAt.x, signAt.z), signAt.z);
    sign.rotation.y = -Math.PI / 2 - signAt.heading;
    this.scene.add(sign);

    // What grows, instanced
    const kit = buildKit(MODELS);
    await breath();
    for (const [name, matrices] of await planting(pace)) {
      const model = kit.get(name);
      if (!model) continue;
      const close = /Meadow|Flowers|Rock|Bush/.test(name);
      // Far firs as rough crowns; the near ones, whole and casting shadows
      for (const part of matrices.length > 1200 ? model.far : model.near) {
        const mesh = new THREE.InstancedMesh(
          part.geometry,
          part.material,
          matrices.length,
        );
        matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.castShadow = !close && matrices.length <= 1200;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        this.scene.add(mesh);
      }
      await pace();
    }

    // The town in the valley
    await breath();
    const buildings = buildingSet();
    await breath();
    for (const [name, matrices] of town()) {
      const model = buildings.get(name) ?? kit.get(name);
      if (!model) continue;
      for (const part of model.near) {
        const mesh = new THREE.InstancedMesh(
          part.geometry,
          part.material,
          matrices.length,
        );
        matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        this.scene.add(mesh);
      }
    }

    // The grass carpet from the road's shoulder, as on the island's verges
    this.scene.add(
      grassCarpet(await grassPatches(pace), { x: 0, z: roadZ(0) }),
    );
    await breath();

    // The rider, on the right of the road, riding up it
    const at = along(RIDER_X, 1, 1.4);
    this.pose = {
      x: at.x,
      // Pitched up the 6.5 % grade about its middle, the rear wheel dipped
      // into the tarmac: the bike stands that much higher
      y: roadY(at.x) + ROAD_LIFT + 0.05,
      z: at.z,
      heading: at.heading,
    };
    this.rider = this.dress(look);
    this.scene.add(this.rider.object);
    this.setSun(3.6, 0.6);
  }

  /** A rider in a look, standing where the menu shows them */
  private dress(look: RiderLook) {
    const rider = new WorldRider(look, 'high');
    rider.object.position.set(this.pose.x, this.pose.y, this.pose.z);
    rider.object.rotation.set(0, -this.pose.heading, Math.atan(0.065), 'YZX');
    rider.object.traverse((child) => {
      if (child instanceof THREE.Mesh) child.castShadow = true;
    });
    return rider;
  }

  setSun(azimuth: number, elevation: number) {
    const direction = new THREE.Vector3(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation),
    );
    islandUniforms.uSunDirection.value.copy(direction);
    tintSky(elevation);
    this.fog.color.copy(SKY.horizon);
    (this.scene.background as THREE.Color).copy(SKY.horizon);
    this.fill.color.copy(SKY.zenith).lerp(new THREE.Color(0xffffff), 0.55);
    const low = 1 - Math.min(1, Math.max(0, (elevation - 0.06) / 0.6));
    this.sun.color.setHSL(
      0.085 - low * 0.03,
      0.55 + low * 0.4,
      0.93 - low * 0.2,
    );
    this.sun.intensity = 2.5 - low * 0.7;
    this.sun.position
      .set(this.pose.x, this.pose.y, this.pose.z)
      .addScaledVector(direction, 300);
    this.sun.target.position.set(this.pose.x, this.pose.y, this.pose.z);
  }

  /**
   * Another look: its rider is put together beside the one shown, its
   * shaders compiled without holding the page, and only then swapped in
   */
  setLook(look: RiderLook) {
    const shown = this.rider.currentLook;
    if (shown && JSON.stringify(shown) === JSON.stringify(look)) return;
    this.asked += 1;
    const turn = this.asked;
    const next = this.dress(look);
    void this.renderer
      .compileAsync(next.object, this.camera, this.scene)
      // Compiled as it is first drawn instead
      .catch(() => undefined)
      .then(() => {
        if (this.gone || turn !== this.asked) return next.dispose();
        next.takeOver(this.rider);
        this.scene.remove(this.rider.object);
        this.rider.dispose();
        this.rider = next;
        this.scene.add(next.object);
      });
  }

  /**
   * The first picture drawn, its shaders compiled without holding the
   * page: behind the loading screen, not in the menu's first frames
   */
  async warm() {
    await warmScene(
      this.renderer,
      this.scene,
      this.camera,
      () => this.idle(0),
      () => this.gone,
    );
    if (!this.gone) this.idle(0);
  }

  /** The camera circles the rider, low, the road and the peaks behind */
  idle(dtS: number) {
    if (dtS > 0) this.fps += (1 / dtS - this.fps) * 0.05;
    islandUniforms.uTime.value += dtS;
    this.orbit += dtS * 0.07;
    this.rider.update(dtS, 0, 0, 0.065);
    // A slow sway of the angle, from the front three-quarter round to the
    // side, never quite behind: the rider and the arch up the road in view
    // From the uphill side, looking across the rider down the valley to
    // the peaks: the front three-quarter, swinging round to the side
    const angle =
      -this.pose.heading - Math.PI / 2 + 0.55 + Math.sin(this.orbit) * 0.75;
    const { x, y, z } = this.pose;
    const distance = 4.7 + Math.sin(this.orbit * 0.7) * 0.5;
    this.camera.position.set(
      x + Math.cos(angle) * distance,
      y + 1.45 + Math.sin(this.orbit * 0.5) * 0.15,
      z + Math.sin(angle) * distance,
    );
    this.camera.position.y = Math.max(
      this.camera.position.y,
      height(this.camera.position.x, this.camera.position.z) + 1,
    );
    if (this.view) {
      this.camera.position.set(...this.view.position);
      this.camera.lookAt(...this.view.look);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.camera.lookAt(x, y + 1.2, z);
    this.renderer.render(this.scene, this.camera);
  }

  frame(dtS: number, _: RiderView) {
    this.idle(dtS);
  }

  surroundings(): Surroundings {
    return { crowd: 0, village: 0, woods: 0.4 };
  }

  setSize(width: number, height: number) {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    // The rider a little off centre on a wide screen, centred on a narrow one
    this.camera.setViewOffset(
      width,
      height,
      width > height ? -width * 0.12 : 0,
      // The view moved down, not tilted: the rider stands over the menu's
      // cards, the peaks and the sky above
      height * 0.22,
      width,
      height,
    );
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.gone = true;
    this.rider.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
