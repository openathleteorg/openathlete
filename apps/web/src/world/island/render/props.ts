import * as THREE from 'three';

import { rng } from '../../scene/random';
import {
  GLASS,
  GRAIN,
  IRON,
  ROOFS,
  ROW_VARIANTS,
  STONE,
  STONE_DARK,
  WALLS,
  WOOD,
  canvasTexture,
  paint,
  rowHouse,
  rowHouseFar,
  structureMaterial,
  tiledRoof,
  windowParts,
} from './buildings';
import type { NatureSet } from './kit';
import { block, limb, merge, softBlock, srgb } from './shapes';

/**
 * The island's props: everything built that is not a house. Village
 * furniture (church, fountain, benches, lamps, café terraces), roadside
 * things (signs, walls, guardrails, poles and wires, bridges), the harbour's
 * and the beaches' bits, the farms' bales and gates.
 *
 * Conventions as in buildings.ts: real metres, the origin on the ground,
 * the front facing +z, painted parts merged into one geometry drawn by the
 * structure material. Things with lettering (signs) are small groups with
 * a canvas texture, cached by their text.
 */

const LIMESTONE = srgb(0xe6d6b4);
const BRONZE = srgb(0x8a6a34);
const WATER = srgb(0x5cb7c4);
const SPRAY = srgb(0xc4e8ee);
const GALVANISED = srgb(0xb4bcc2);
const CABLE = srgb(0x34363a);

// ---------------------------------------------------------------------------
// Shared pieces

/** A half disc of radius r standing in the xy plane, `depth` thick from z = 0 */
function halfDisc(r: number, depth: number, segments = 12) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, r, 0, Math.PI, false);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: segments,
  });
}

/**
 * An arched opening's parts, facing +z, its sill at y = 0 and its face at
 * z = 0: a stone surround a little proud, the glass (or a door) inside.
 */
function archedOpening(
  width: number,
  height: number,
  fill: THREE.Color,
  frame = STONE,
  fillGrain: (typeof GRAIN)[keyof typeof GRAIN] = GRAIN.none,
) {
  const r = width / 2;
  const fr = r + 0.22;
  const straight = height - r;
  return [
    paint(
      block(width + 0.44, straight, 0.12, 0, -0.1, 0.0),
      frame,
      GRAIN.stone,
    ),
    paint(
      halfDisc(fr, 0.12).translate(0, straight - 0.1, -0.06),
      frame,
      GRAIN.stone,
    ),
    paint(block(width, straight, 0.12, 0, 0, 0.04), fill, fillGrain),
    paint(halfDisc(r, 0.12).translate(0, straight, -0.02), fill, fillGrain),
  ];
}

/** A bell, turned: crown, waist, flared lip */
function bell(height: number) {
  const s = height;
  const profile = [
    [0, 1],
    [0.18, 1],
    [0.26, 0.92],
    [0.3, 0.7],
    [0.34, 0.4],
    [0.44, 0.14],
    [0.5, 0.02],
    [0.47, 0],
    [0.4, 0.06],
  ].map(([x, y]) => new THREE.Vector2(x * s, y * s));
  return paint(new THREE.LatheGeometry(profile, 14), BRONZE);
}

/** A regular polygon ring (outer and inner radius), lying flat from y = 0 to `height` */
function polygonRing(
  sides: number,
  outer: number,
  inner: number,
  height: number,
) {
  const corner = (r: number, k: number) =>
    new THREE.Vector2(
      r * Math.sin((k / sides) * Math.PI * 2),
      -r * Math.cos((k / sides) * Math.PI * 2),
    );
  const shape = new THREE.Shape(
    Array.from({ length: sides }, (_, k) => corner(outer, k)),
  );
  if (inner > 0)
    shape.holes.push(
      new THREE.Path(
        Array.from({ length: sides }, (_, k) => corner(inner, sides - k)),
      ),
    );
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
  });
  // Laid flat: the extrusion goes up, corners where a cylinder has them
  return geometry.rotateX(-Math.PI / 2);
}

/** A tube along a curve, painted */
function tube(
  points: THREE.Vector3[],
  radius: number,
  colour: THREE.Color,
  segments = 12,
  radial = 5,
) {
  return paint(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points),
      segments,
      radius,
      radial,
      false,
    ),
    colour,
  );
}

/**
 * Tiles on a round roof: every other radial face a shade darker, the
 * channels of the tiles running down from the apex.
 */
function channelled(geometry: THREE.BufferGeometry, roof: THREE.Color) {
  const g = geometry.toNonIndexed();
  const positions = g.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const dark = roof.clone().multiplyScalar(0.8);
  for (let i = 0; i < positions.count; i += 3) {
    let x = 0;
    let z = 0;
    for (let k = 0; k < 3; k += 1) {
      x += positions.getX(i + k);
      z += positions.getZ(i + k);
    }
    const stripe = Math.floor((Math.atan2(x, z) + Math.PI) / (Math.PI / 28));
    const c = stripe % 2 ? roof : dark;
    for (let k = 0; k < 3; k += 1) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}

const mesh = (geometry: THREE.BufferGeometry) => {
  const m = new THREE.Mesh(geometry, structureMaterial());
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

// ---------------------------------------------------------------------------
// Terraced houses

/** The terraced houses as a model set, `Row_0`..., like the lone houses */
export function rowHouseSet(): NatureSet {
  const material = structureMaterial();
  const set: NatureSet = new Map();
  for (const v of ROW_VARIANTS) {
    const near = [
      { geometry: rowHouse(v.seed, v.width, v.floors, v.corner), material },
    ];
    set.set(v.name, {
      name: v.name,
      near,
      mid: near,
      far: [{ geometry: rowHouseFar(v.seed, v.width, v.floors), material }],
    });
  }
  return set;
}

/** A stretch of street: terraced houses side by side, for the catalogue */
function terraceSample(names: string[]) {
  const group = new THREE.Group();
  const variants = names.map((n) => ROW_VARIANTS.find((v) => v.name === n)!);
  const total = variants.reduce((sum, v) => sum + v.width, 0);
  let x = -total / 2;
  for (const v of variants) {
    const m = mesh(rowHouse(v.seed, v.width, v.floors, v.corner));
    m.position.x = x + v.width / 2;
    x += v.width;
    group.add(m);
  }
  return group;
}

// ---------------------------------------------------------------------------
// Church and chapel

/** The church's nave; the tower and the apse stand out of it */
export const CHURCH = {
  width: 9,
  depth: 20,
  /** Everything the church covers, steps, tower and apse included */
  footprint: { minX: -8.6, maxX: 4.7, minZ: -13.7, maxZ: 11.9 },
};

/**
 * A Provençal village church: a stone nave under a tiled roof, a portal
 * up three steps and a rose window, a round apse at the back, and a square
 * bell tower at the front corner, its bell in an open belfry under a low
 * pyramid roof or a wrought-iron campanile.
 */
export function church(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const { width: W, depth: D } = CHURCH;
  const front = D / 2;
  const wallH = 9;
  const rise = 2.8;
  const stone = LIMESTONE.clone().multiplyScalar(0.94 + random() * 0.08);
  const roof = ROOFS[Math.floor(random() * ROOFS.length)];
  const parts: THREE.BufferGeometry[] = [
    paint(block(W, wallH + 1, D, 0, -1, 0), stone, GRAIN.stone),
    paint(block(W + 0.2, 0.6, D + 0.2, 0, -0.2, 0), STONE_DARK, GRAIN.stone),
  ];
  // The roof, its ridge along the nave
  parts.push(
    tiledRoof(D, W, rise, roof, stone, wallH, {
      gable: GRAIN.stone,
      tiles: GRAIN.tilesAcross,
    }).rotateY(Math.PI / 2),
  );
  // Raking cornices up the facade's gable, under the tiles' edge
  const rake = Math.hypot(W / 2, rise);
  const angle = Math.atan2(rise, W / 2);
  for (const side of [-1, 1]) {
    const cornice = block(rake + 0.2, 0.22, 0.2, 0, -0.11, 0);
    cornice.rotateZ(-side * angle);
    cornice.translate((side * W) / 4, wallH + rise / 2 - 0.13, front + 0.1);
    parts.push(paint(cornice, STONE, GRAIN.stone));
  }
  // Pilasters at the facade's corners
  for (const side of [-1, 1])
    parts.push(
      paint(
        block(0.6, wallH, 0.16, side * (W / 2 - 0.3), 0, front + 0.08),
        STONE,
        GRAIN.stone,
      ),
    );
  // Three steps up to the portal
  for (let s = 0; s < 3; s += 1)
    parts.push(
      paint(
        block(
          5.2 - s * 0.8,
          0.2,
          1.8 - s * 0.6,
          0,
          -0.05 + s * 0.2,
          front + 0.9 - s * 0.3,
        ),
        STONE_DARK,
        GRAIN.stone,
      ),
    );
  // The portal: an arched stone frame, a studded wooden door
  parts.push(
    ...archedOpening(
      1.9,
      3.6,
      WOOD.clone().multiplyScalar(0.7),
      STONE,
      GRAIN.wood,
    ).map((g) => g.translate(0, 0.55, front + 0.02)),
  );
  parts.push(paint(block(0.05, 2.9, 0.18, 0, 0.6, front + 0.06), IRON));
  // The rose window
  parts.push(
    paint(
      new THREE.TorusGeometry(0.95, 0.16, 6, 20).translate(0, 6.7, front + 0.1),
      STONE,
      GRAIN.stone,
    ),
    paint(
      new THREE.CircleGeometry(0.9, 20).translate(0, 6.7, front + 0.04),
      GLASS,
    ),
  );
  for (let k = 0; k < 4; k += 1)
    parts.push(
      paint(
        block(0.06, 1.8, 0.06, 0, -0.9, 0)
          .rotateZ((k / 4) * Math.PI)
          .translate(0, 6.7, front + 0.08),
        STONE,
      ),
    );
  // A cross over the gable
  const apex = wallH + rise + 0.34;
  parts.push(
    paint(block(0.12, 1.3, 0.12, 0, apex, front - 0.1), IRON),
    paint(block(0.7, 0.12, 0.12, 0, apex + 0.8, front - 0.1), IRON),
  );

  // Tall arched windows down the sides, buttresses between them
  for (const side of [-1, 1] as const) {
    for (const z of [-6.5, -1.5, 3.5]) {
      const window = archedOpening(0.8, 2.6, GLASS);
      for (const g of window)
        parts.push(
          g.rotateY((side * Math.PI) / 2).translate((side * W) / 2, 4.6, z),
        );
    }
    for (const z of [-9, -4, 1])
      parts.push(
        paint(
          block(0.6, 5.5, 0.9, side * (W / 2 + 0.3), -0.2, z),
          stone.clone().multiplyScalar(0.96),
          GRAIN.stone,
        ),
        paint(
          block(0.62, 0.18, 0.92, side * (W / 2 + 0.3), 5.3, z),
          STONE,
          GRAIN.stone,
        ),
      );
  }

  // The apse: a half round at the back, under a half cone of tiles
  const apseR = 3.6;
  const apseH = 7.5;
  parts.push(
    paint(
      new THREE.CylinderGeometry(
        apseR,
        apseR,
        apseH + 1,
        16,
        1,
        true,
        Math.PI / 2,
        Math.PI,
      ).translate(0, (apseH - 1) / 2, -front),
      stone,
      GRAIN.stone,
    ),
    paint(
      new THREE.CylinderGeometry(
        apseR + 0.1,
        apseR + 0.1,
        0.22,
        16,
        1,
        false,
        Math.PI / 2,
        Math.PI,
      ).translate(0, apseH - 0.35, -front),
      STONE,
      GRAIN.stone,
    ),
    paint(
      channelled(
        new THREE.ConeGeometry(
          apseR + 0.45,
          2.1,
          28,
          1,
          true,
          Math.PI / 2,
          Math.PI,
        ),
        roof,
      ).translate(0, apseH + 1.05, -front),
      roof,
    ),
  );
  // A slit window in the apse
  parts.push(
    ...archedOpening(0.5, 1.8, GLASS).map((g) =>
      g.rotateY(Math.PI).translate(0, 3.6, -front - apseR + 0.01),
    ),
  );

  // The bell tower, at the front left corner
  const tx = -W / 2 - 2;
  const tz = front - 2;
  const shaftH = 15;
  const towerStone = stone.clone().multiplyScalar(0.97);
  parts.push(
    paint(block(4, shaftH + 1, 4, tx, -1, tz), towerStone, GRAIN.stone),
    paint(block(4.2, 0.6, 4.2, tx, -0.2, tz), STONE_DARK, GRAIN.stone),
    paint(block(4.3, 0.25, 4.3, tx, shaftH, tz), STONE, GRAIN.stone),
  );
  // Slits up the shaft
  for (const y of [5.5, 9.5]) {
    parts.push(paint(block(0.32, 1.1, 0.06, tx, y, tz + 2.02), GLASS));
    parts.push(paint(block(0.06, 1.1, 0.32, tx - 2.02, y, tz), GLASS));
  }
  // The clock
  parts.push(
    paint(
      new THREE.CircleGeometry(0.85, 20).translate(tx, 12.6, tz + 2.03),
      srgb(0xf6f1e4),
    ),
    paint(
      new THREE.TorusGeometry(0.88, 0.07, 5, 20).translate(tx, 12.6, tz + 2.05),
      IRON,
    ),
    paint(
      block(0.07, 0.55, 0.03, 0, 0, 0)
        .rotateZ(-0.9)
        .translate(tx, 12.6, tz + 2.06),
      IRON,
    ),
    paint(
      block(0.06, 0.72, 0.03, 0, 0, 0)
        .rotateZ(0.35)
        .translate(tx, 12.6, tz + 2.07),
      IRON,
    ),
  );
  // The belfry: four arched walls on the shaft, the bell inside
  const belfryH = 3.35;
  const belfry = (panel: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-panel / 2, 0);
    shape.lineTo(panel / 2, 0);
    shape.lineTo(panel / 2, belfryH);
    shape.lineTo(-panel / 2, belfryH);
    shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-0.85, 0.4);
    hole.lineTo(0.85, 0.4);
    hole.lineTo(0.85, 2.1);
    hole.absarc(0, 2.1, 0.85, 0, Math.PI, false);
    hole.lineTo(-0.85, 0.4);
    shape.holes.push(hole);
    return new THREE.ExtrudeGeometry(shape, {
      depth: 0.45,
      bevelEnabled: false,
      curveSegments: 10,
    }).translate(0, 0, -0.225);
  };
  const by = shaftH + 0.25;
  for (const side of [-1, 1]) {
    parts.push(
      paint(
        belfry(4).translate(tx, by, tz + side * 1.775),
        towerStone,
        GRAIN.stone,
      ),
      paint(
        belfry(3.1)
          .rotateY(Math.PI / 2)
          .translate(tx + side * 1.775, by, tz),
        towerStone,
        GRAIN.stone,
      ),
    );
  }
  parts.push(
    paint(block(3.1, 0.25, 0.3, tx, by + 2.15, tz), WOOD, GRAIN.wood),
    bell(1.05).translate(tx, by + 1.05, tz),
    paint(block(0.4, 0.12, 0.3, tx, by + 2.04, tz), IRON),
    paint(block(4.4, 0.25, 4.4, tx, by + belfryH, tz), STONE, GRAIN.stone),
  );
  const top = by + belfryH + 0.25;
  if (random() < 0.5) {
    // A low pyramid of tiles and a finial
    parts.push(
      paint(
        new THREE.ConeGeometry(3.3, 1.9, 4, 1)
          .rotateY(Math.PI / 4)
          .translate(tx, top + 0.95, tz),
        roof,
      ),
      paint(
        new THREE.SphereGeometry(0.16, 8, 6).translate(tx, top + 1.95, tz),
        BRONZE,
      ),
      paint(block(0.08, 0.9, 0.08, tx, top + 2.0, tz), IRON),
      paint(block(0.45, 0.08, 0.08, tx, top + 2.55, tz), IRON),
    );
  } else {
    // A Provençal campanile: a wrought-iron cage, a small bell in it
    const ribs = 6;
    for (let k = 0; k < ribs; k += 1) {
      const a = (k / ribs) * Math.PI * 2;
      const at = (r: number, y: number) =>
        new THREE.Vector3(tx + Math.cos(a) * r, top + y, tz + Math.sin(a) * r);
      parts.push(
        tube(
          [at(1.3, 0), at(1.5, 0.9), at(1.1, 1.9), at(0.35, 2.55), at(0, 2.75)],
          0.04,
          IRON,
        ),
      );
    }
    parts.push(
      paint(
        new THREE.TorusGeometry(1.3, 0.05, 4, 24)
          .rotateX(Math.PI / 2)
          .translate(tx, top + 0.02, tz),
        IRON,
      ),
      paint(
        new THREE.TorusGeometry(1.5, 0.035, 4, 24)
          .rotateX(Math.PI / 2)
          .translate(tx, top + 0.9, tz),
        IRON,
      ),
      bell(0.6).translate(tx, top + 1.1, tz),
      paint(block(0.05, 0.5, 0.05, tx, top + 1.7, tz), IRON),
      paint(block(0.06, 1.0, 0.06, tx, top + 2.7, tz), IRON),
      paint(block(0.5, 0.06, 0.06, tx, top + 3.3, tz), IRON),
      paint(block(0.06, 0.06, 0.9, tx, top + 3.1, tz + 0.1), IRON),
    );
  }
  return merge(parts);
}

/**
 * A chapel for a cape or a col: lime-washed, a tiled roof, an arched door,
 * and a bell gable rising from its front.
 */
export function chapel(): THREE.BufferGeometry {
  const W = 5;
  const D = 8;
  const front = D / 2;
  const wallH = 4.5;
  const rise = 1.8;
  const wall = WALLS[0];
  const roof = ROOFS[1];
  const parts: THREE.BufferGeometry[] = [
    paint(block(W, wallH + 1, D, 0, -1, 0), wall, GRAIN.plaster),
    paint(block(W + 0.18, 0.6, D + 0.18, 0, -0.2, 0), STONE_DARK, GRAIN.stone),
    tiledRoof(D, W, rise, roof, wall, wallH, {
      tiles: GRAIN.tilesAcross,
      // A short overhang: the bell gable stands proud of it
      sideOverhang: 0.12,
    }).rotateY(Math.PI / 2),
    paint(
      block(2.4, 0.18, 1.2, 0, -0.05, front + 0.6),
      STONE_DARK,
      GRAIN.stone,
    ),
  ];
  // Quoins up the four corners
  for (const cx of [-W / 2, W / 2])
    for (const cz of [-D / 2, D / 2])
      for (let q = 0; 0.4 + q * 0.5 + 0.42 <= wallH - 0.1; q += 1) {
        const long = q % 2 === 0;
        parts.push(
          paint(
            block(
              long ? 0.6 : 0.36,
              0.42,
              long ? 0.36 : 0.6,
              cx - Math.sign(cx) * (long ? 0.28 : 0.16) + Math.sign(cx) * 0.02,
              0.4 + q * 0.5,
              cz - Math.sign(cz) * (long ? 0.16 : 0.28) + Math.sign(cz) * 0.02,
            ),
            STONE,
            GRAIN.stone,
          ),
        );
      }
  parts.push(
    ...archedOpening(
      1.3,
      2.5,
      WOOD.clone().multiplyScalar(0.75),
      STONE,
      GRAIN.wood,
    ).map((g) => g.translate(0, 0.13, front + 0.02)),
    paint(
      new THREE.TorusGeometry(0.36, 0.09, 5, 16).translate(
        0,
        3.75,
        front + 0.06,
      ),
      STONE,
      GRAIN.stone,
    ),
    paint(
      new THREE.CircleGeometry(0.33, 16).translate(0, 3.75, front + 0.02),
      GLASS,
    ),
  );
  for (const side of [-1, 1] as const)
    parts.push(
      ...archedOpening(0.5, 1.4, GLASS).map((g) =>
        g.rotateY((side * Math.PI) / 2).translate((side * W) / 2, 2.0, 0.5),
      ),
    );
  // The bell gable: a wall rising through the roof from the facade
  const gable = new THREE.Shape();
  gable.moveTo(-0.85, 0);
  gable.lineTo(0.85, 0);
  gable.lineTo(0.85, 2.0);
  gable.lineTo(0, 2.55);
  gable.lineTo(-0.85, 2.0);
  gable.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-0.42, 0.85);
  hole.lineTo(0.42, 0.85);
  hole.lineTo(0.42, 1.35);
  hole.absarc(0, 1.35, 0.42, 0, Math.PI, false);
  hole.lineTo(-0.42, 0.85);
  gable.holes.push(hole);
  const base = wallH + rise - 0.8;
  parts.push(
    paint(
      new THREE.ExtrudeGeometry(gable, {
        depth: 0.42,
        bevelEnabled: false,
        curveSegments: 8,
      }).translate(0, base, front - 0.22),
      wall,
      GRAIN.plaster,
    ),
    bell(0.55).translate(0, base + 0.95, front - 0.01),
    paint(block(0.84, 0.08, 0.1, 0, base + 1.66, front - 0.01), IRON),
    paint(block(0.08, 0.7, 0.08, 0, base + 2.45, front - 0.01), IRON),
    paint(block(0.4, 0.08, 0.08, 0, base + 2.85, front - 0.01), IRON),
  );
  return merge(parts);
}

// ---------------------------------------------------------------------------
// Water: fountain, trough, wash house

/** The village fountain: an octagonal basin, a column with four spouts */
export function fountain(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    paint(
      polygonRing(8, 2.15, 0, 0.25).translate(0, -0.05, 0),
      STONE_DARK,
      GRAIN.stone,
    ),
    paint(
      polygonRing(8, 1.62, 1.36, 0.6).translate(0, 0.2, 0),
      LIMESTONE,
      GRAIN.stone,
    ),
    paint(
      polygonRing(8, 1.74, 1.28, 0.13).translate(0, 0.8, 0),
      STONE,
      GRAIN.stone,
    ),
    paint(polygonRing(8, 1.4, 0, 0.36).translate(0, 0.2, 0), STONE_DARK),
    paint(
      polygonRing(8, 1.38, 0, 0.02).translate(0, 0.66, 0),
      WATER,
      GRAIN.water,
    ),
    // The column: shaft, capital, a pine-cone finial
    paint(
      new THREE.CylinderGeometry(0.22, 0.3, 2.0, 8).translate(0, 1.5, 0),
      LIMESTONE,
      GRAIN.stone,
    ),
    paint(
      new THREE.CylinderGeometry(0.42, 0.42, 0.2, 8).translate(0, 0.62, 0),
      STONE,
    ),
    paint(
      new THREE.CylinderGeometry(0.36, 0.26, 0.24, 8).translate(0, 2.6, 0),
      STONE,
    ),
    paint(
      new THREE.LatheGeometry(
        [
          [0, 0],
          [0.16, 0],
          [0.09, 0.1],
          [0.24, 0.3],
          [0.22, 0.46],
          [0.1, 0.54],
          [0.12, 0.6],
          [0.06, 0.66],
          [0, 0.78],
        ].map(([x, y]) => new THREE.Vector2(x, y)),
        10,
      ).translate(0, 2.72, 0),
      LIMESTONE,
    ),
  ];
  for (let k = 0; k < 4; k += 1) {
    const a = (k / 4) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    parts.push(
      paint(
        new THREE.SphereGeometry(0.13, 8, 6).translate(
          dir.x * 0.24,
          1.6,
          dir.z * 0.24,
        ),
        STONE,
      ),
      paint(
        new THREE.CylinderGeometry(0.035, 0.035, 0.36, 6)
          .rotateX(Math.PI / 2)
          .rotateY(a)
          .translate(dir.x * 0.42, 1.6, dir.z * 0.42),
        BRONZE,
      ),
    );
    // The water's arc into the basin
    const jet = Array.from({ length: 6 }, (_, i) => {
      const t = i / 5;
      const r = 0.6 + t * 0.45;
      return new THREE.Vector3(
        dir.x * r,
        1.6 + 0.05 * t - 0.98 * t * t,
        dir.z * r,
      );
    });
    parts.push(tube(jet, 0.04, SPRAY, 8, 4));
  }
  return merge(parts);
}

/** A roadside trough: a stone basin, a stela behind it, a spout running */
export function trough(): THREE.BufferGeometry {
  const L = 2.2;
  const Dz = 0.7;
  const H = 0.62;
  const stone = LIMESTONE.clone().multiplyScalar(0.95);
  const parts: THREE.BufferGeometry[] = [
    paint(block(L, 0.2, Dz, 0, -0.1, 0), stone, GRAIN.stone),
    paint(block(L, H, 0.12, 0, 0, Dz / 2 - 0.06), stone, GRAIN.stone),
    paint(block(L, H, 0.12, 0, 0, -Dz / 2 + 0.06), stone, GRAIN.stone),
    paint(block(0.12, H, Dz - 0.24, L / 2 - 0.06, 0, 0), stone, GRAIN.stone),
    paint(block(0.12, H, Dz - 0.24, -L / 2 + 0.06, 0, 0), stone, GRAIN.stone),
    paint(block(L - 0.24, 0.02, Dz - 0.24, 0, 0.5, 0), WATER, GRAIN.water),
    // The stela, with its rounded top
    paint(block(0.9, 1.35, 0.26, 0, -0.1, -Dz / 2 - 0.08), STONE, GRAIN.stone),
    paint(
      halfDisc(0.45, 0.26).translate(0, 1.25, -Dz / 2 - 0.21),
      STONE,
      GRAIN.stone,
    ),
    paint(
      new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6)
        .rotateX(Math.PI / 2)
        .translate(0, 1.0, -Dz / 2 + 0.15),
      BRONZE,
    ),
    tube(
      [
        new THREE.Vector3(0, 0.99, -Dz / 2 + 0.34),
        new THREE.Vector3(0, 0.85, -Dz / 2 + 0.4),
        new THREE.Vector3(0, 0.5, -Dz / 2 + 0.42),
      ],
      0.03,
      SPRAY,
      6,
      4,
    ),
  ];
  return merge(parts);
}

// ---------------------------------------------------------------------------
// Bridges, walls, rails, poles

/** A deterministic 0..1 from a position: the same stone at the same place */
const hash2 = (x: number, z: number) => {
  const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return h - Math.floor(h);
};

/** Faces coloured in alternating bands by their angle round a centre: voussoirs */
function voussoirs(
  geometry: THREE.BufferGeometry,
  cx: number,
  cy: number,
  light: THREE.Color,
  dark: THREE.Color,
  step: number,
) {
  const g = geometry.toNonIndexed();
  const positions = g.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i += 3) {
    let x = 0;
    let y = 0;
    for (let k = 0; k < 3; k += 1) {
      x += positions.getX(i + k) / 3;
      y += positions.getY(i + k) / 3;
    }
    const band = Math.floor(Math.atan2(y - cy, x - cx) / step);
    const c = band % 2 ? light : dark;
    for (let k = 0; k < 3; k += 1) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A stone arch bridge along x, from -length/2 to +length/2 over the gap,
 * its abutments running 3 m on into each bank and 2 m below the stream
 * bed (y = -depth). The deck's top is at y = -0.08, under the road drawn
 * over it; the parapets stand on the deck's edges, their inner faces at
 * ±roadWidth/2. Long spans get several arches on piers with cutwaters.
 */
export function bridge(
  length: number,
  roadWidth: number,
  depth: number,
): THREE.BufferGeometry {
  const W = roadWidth + 1;
  const ext = 3;
  const top = -0.08;
  const bottom = -depth - 2;
  const crown = top - 0.9;
  const arches = Math.max(1, Math.ceil(length / 14));
  const pier = 1.6;
  const span = (length - (arches - 1) * pier) / arches;
  const rise = Math.max(0.6, Math.min(span / 2, crown + depth));
  const spring = crown - rise;
  const R = (span * span) / 4 / (2 * rise) + rise / 2;
  const stone = LIMESTONE.clone().multiplyScalar(0.92);
  const outer = new THREE.Shape();
  outer.moveTo(-length / 2 - ext, bottom);
  outer.lineTo(length / 2 + ext, bottom);
  outer.lineTo(length / 2 + ext, top);
  outer.lineTo(-length / 2 - ext, top);
  outer.closePath();
  const parts: THREE.BufferGeometry[] = [];
  for (let a = 0; a < arches; a += 1) {
    const cx = -length / 2 + span / 2 + a * (span + pier);
    const cy = spring + rise - R;
    const a0 = Math.atan2(spring - cy, span / 2);
    const hole = new THREE.Path();
    hole.moveTo(cx - span / 2, -depth - 1);
    hole.lineTo(cx + span / 2, -depth - 1);
    hole.lineTo(cx + span / 2, spring);
    hole.absarc(cx, cy, R, a0, Math.PI - a0, false);
    hole.lineTo(cx - span / 2, -depth - 1);
    outer.holes.push(hole);
    // The voussoirs: a ring of dressed stones round the arch, both faces
    const ring = new THREE.Shape();
    ring.absarc(cx, cy, R + 0.55, a0, Math.PI - a0, false);
    ring.absarc(cx, cy, R, Math.PI - a0, a0, true);
    ring.closePath();
    for (const side of [-1, 1]) {
      const band = new THREE.ExtrudeGeometry(ring, {
        depth: 0.08,
        bevelEnabled: false,
        curveSegments: 18,
      }).translate(0, 0, side > 0 ? W / 2 - 0.02 : -W / 2 - 0.06);
      parts.push(
        paint(
          voussoirs(band, cx, cy, STONE, LIMESTONE, 0.55 / R),
          STONE,
          GRAIN.none,
        ),
      );
    }
    // Cutwaters on the piers, pointed against the stream
    if (a > 0) {
      const px = cx - span / 2 - pier / 2;
      for (const side of [-1, 1]) {
        const h = spring + 0.6 - bottom;
        const cut = new THREE.CylinderGeometry(pier / 2, pier / 2, h, 3);
        if (side < 0) cut.rotateY(Math.PI);
        parts.push(
          paint(
            cut.translate(px, bottom + h / 2, side * (W / 2 + 0.05)),
            stone,
            GRAIN.stone,
          ),
          paint(
            new THREE.ConeGeometry(pier / 2, 0.7, 3)
              .rotateY(side < 0 ? Math.PI : 0)
              .translate(px, bottom + h + 0.35, side * (W / 2 + 0.05)),
            STONE,
          ),
        );
      }
    }
  }
  parts.push(
    paint(
      new THREE.ExtrudeGeometry(outer, {
        depth: W,
        bevelEnabled: false,
        curveSegments: 18,
      }).translate(0, 0, -W / 2),
      stone,
      GRAIN.stone,
    ),
  );
  // A string course at the deck, then the parapets with their copings
  // A hair short of the abutments' ends, not in their plane
  const run = length + 2 * ext - 0.04;
  parts.push(
    paint(block(run, 0.22, W + 0.16, 0, top - 0.35, 0), STONE, GRAIN.stone),
  );
  const parapet = length + 2;
  for (const side of [-1, 1]) {
    const z = side * (W / 2 - 0.25);
    parts.push(
      paint(block(parapet, 0.8, 0.5, 0, top, z), stone, GRAIN.stone),
      paint(
        block(parapet + 0.1, 0.12, 0.62, 0, top + 0.8, z),
        STONE,
        GRAIN.stone,
      ),
    );
    for (const end of [-1, 1])
      parts.push(
        paint(
          block(0.7, 1.08, 0.7, end * (parapet / 2 + 0.3), top - 0.1, z),
          stone,
          GRAIN.stone,
        ),
        paint(
          block(0.8, 0.14, 0.8, end * (parapet / 2 + 0.3), top + 0.98, z),
          STONE,
          GRAIN.stone,
        ),
      );
  }
  return merge(parts);
}

type GroundPoint = [number, number, number];

/** Unit tangent and left normal at each point of a polyline, on the ground plane */
function frames(points: GroundPoint[]) {
  return points.map((_, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dz) || 1;
    // Left of the direction of travel: heading +x, left is -z
    return { tx: dx / l, tz: dz / l, nx: dz / l, nz: -dx / l };
  });
}

/** Triangles straight into arrays, for the long generated runs */
class Builder {
  positions: number[] = [];
  colours: number[] = [];
  quad(
    a: number[],
    b: number[],
    c: number[],
    d: number[],
    colour: THREE.Color,
  ) {
    for (const v of [a, b, c, a, c, d]) {
      this.positions.push(v[0], v[1], v[2]);
      this.colours.push(colour.r, colour.g, colour.b);
    }
  }
  geometry(grain: (typeof GRAIN)[keyof typeof GRAIN]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(this.positions, 3),
    );
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    g.computeVertexNormals();
    return paint(g, STONE, grain);
  }
}

/**
 * A dry-stone wall along a ground polyline (each point's y is the ground
 * there), from 0.3 m under it to `height` over it: battered faces of
 * coursed stone, each stretch its own shade, an uneven coping of upright
 * stones. About sixteen triangles a stretch: kilometres of it are cheap.
 */
export function stoneWall(
  points: GroundPoint[],
  height: number,
): THREE.BufferGeometry {
  const b = new Builder();
  const f = frames(points);
  const base = srgb(0xc2b398);
  const coping = srgb(0xa89a80);
  const at = (i: number, out: number, up: number, side: number) => [
    points[i][0] + f[i].nx * out * side,
    points[i][1] + up,
    points[i][2] + f[i].nz * out * side,
  ];
  // The coping's line wanders a little, stone by stone
  const tops = points.map(
    ([x, , z]) => height + (hash2(x * 0.7, z * 0.7) - 0.5) * 0.14,
  );
  for (let i = 0; i + 1 < points.length; i += 1) {
    const shadeBy = 0.9 + hash2(points[i][0], points[i][2]) * 0.16;
    const face = base.clone().multiplyScalar(shadeBy);
    const j = i + 1;
    for (const side of [1, -1]) {
      const quad = [
        at(i, 0.27, -0.3, side),
        at(j, 0.27, -0.3, side),
        at(j, 0.21, tops[j] - 0.08, side),
        at(i, 0.21, tops[i] - 0.08, side),
      ];
      if (side < 0) b.quad(quad[0], quad[1], quad[2], quad[3], face);
      else b.quad(quad[1], quad[0], quad[3], quad[2], face);
      // The coping overhangs a little
      const cap = [
        at(i, 0.26, tops[i] - 0.1, side),
        at(j, 0.26, tops[j] - 0.1, side),
        at(j, 0.24, tops[j] + 0.06, side),
        at(i, 0.24, tops[i] + 0.06, side),
      ];
      const capColour = coping.clone().multiplyScalar(shadeBy);
      if (side < 0) b.quad(cap[0], cap[1], cap[2], cap[3], capColour);
      else b.quad(cap[1], cap[0], cap[3], cap[2], capColour);
    }
    b.quad(
      at(i, 0.24, tops[i] + 0.06, -1),
      at(j, 0.24, tops[j] + 0.06, -1),
      at(j, 0.24, tops[j] + 0.06, 1),
      at(i, 0.24, tops[i] + 0.06, 1),
      coping.clone().multiplyScalar(shadeBy * 1.05),
    );
  }
  // Both ends closed
  for (const [i, sign] of [
    [0, -1],
    [points.length - 1, 1],
  ] as const) {
    const back = (out: number, up: number) => {
      const p = at(i, out, up, 1);
      return [
        p[0] + f[i].tx * sign * 0.001,
        p[1],
        p[2] + f[i].tz * sign * 0.001,
      ];
    };
    const l = (out: number, up: number) => {
      const p = at(i, out, up, -1);
      return [p[0], p[1], p[2]];
    };
    const corners = [
      back(0.27, -0.3),
      l(0.27, -0.3),
      l(0.24, tops[i] + 0.06),
      back(0.24, tops[i] + 0.06),
    ];
    // Wound to face out of the wall's end
    if (sign < 0) b.quad(corners[0], corners[1], corners[2], corners[3], base);
    else b.quad(corners[1], corners[0], corners[3], corners[2], base);
  }
  return b.geometry(GRAIN.stone);
}

/**
 * A galvanised W-beam guardrail along a polyline (the road's edge, each
 * point on the ground): posts every 4 m on the line, the beam on the left
 * of the direction of travel, 0.45 to 0.77 m up, a red reflector on every
 * other post, the ends bent back to the ground. Reverse the points to put
 * the beam on the other side.
 */
export function guardrail(points: GroundPoint[]): THREE.BufferGeometry {
  const b = new Builder();
  const f = frames(points);
  const steel = GALVANISED;
  const shadow = GALVANISED.clone().multiplyScalar(0.78);
  // The W: out from the posts, in, out, in
  const profile: [number, number][] = [
    [0.1, 0.45],
    [0.19, 0.53],
    [0.12, 0.61],
    [0.19, 0.69],
    [0.1, 0.77],
  ];
  const ring = (i: number, along = 0, drop = 0, inward = 0) =>
    profile.map(([out, up]) => [
      points[i][0] + f[i].nx * (out - inward) + f[i].tx * along,
      points[i][1] + up - drop,
      points[i][2] + f[i].nz * (out - inward) + f[i].tz * along,
    ]);
  const strip = (r0: number[][], r1: number[][]) => {
    for (let k = 0; k + 1 < profile.length; k += 1)
      // Wound to face out, away from the posts
      b.quad(r1[k], r0[k], r0[k + 1], r1[k + 1], k % 2 ? shadow : steel);
  };
  for (let i = 0; i + 1 < points.length; i += 1) strip(ring(i), ring(i + 1));
  // The ends: bent back and down into the ground
  strip(ring(0, -1.2, 0.5, 0.25), ring(0));
  strip(ring(points.length - 1), ring(points.length - 1, 1.2, 0.5, 0.25));

  // Posts by distance along the line
  const parts: THREE.BufferGeometry[] = [b.geometry(GRAIN.none)];
  let travelled = 0;
  let next = 0;
  let count = 0;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i];
    const c = points[i + 1];
    const l = Math.hypot(c[0] - a[0], c[2] - a[2]);
    while (next <= travelled + l) {
      const t = l > 0 ? (next - travelled) / l : 0;
      const x = a[0] + (c[0] - a[0]) * t;
      const y = a[1] + (c[1] - a[1]) * t;
      const z = a[2] + (c[2] - a[2]) * t;
      const turn = Math.atan2(f[i].tx, f[i].tz);
      parts.push(
        paint(
          block(0.12, 1.12, 0.1, 0, -0.3, 0).rotateY(turn).translate(x, y, z),
          shadow,
        ),
        // The spacer between the post and the beam
        paint(
          block(0.1, 0.24, 0.12, 0, 0.5, 0)
            .translate(0.08, 0, 0)
            .rotateY(turn)
            .translate(x, y, z),
          steel,
        ),
      );
      if (count % 2 === 0)
        parts.push(
          paint(
            block(0.08, 0.06, 0.04, 0, 0.84, 0)
              .translate(0, 0, 0)
              .rotateY(turn)
              .translate(x + f[i].nx * 0.07, y, z + f[i].nz * 0.07),
            srgb(0xe0352b),
          ),
        );
      count += 1;
      next += 4;
    }
    travelled += l;
  }
  return merge(parts);
}

/** Height of a utility pole's top, m */
export const POLE_HEIGHT = 8;
/** Where the three wires sit on a pole, in its own frame (crossarm along x) */
const POLE_WIRES: [number, number, number][] = [
  [-0.75, 7.83, 0],
  [0.75, 7.83, 0],
  [0, 8.18, 0],
];

/**
 * A wooden utility pole: a tarred foot, a crossarm with two glass
 * insulators, a third on the top. Its crossarm runs along local x: turn
 * it with `poleTurns` so the line runs along its local z.
 */
export function utilityPole(): THREE.BufferGeometry {
  const pole = srgb(0x7a5a3e);
  const insulator = srgb(0x8fc7b0);
  const parts: THREE.BufferGeometry[] = [
    paint(
      new THREE.CylinderGeometry(0.11, 0.15, POLE_HEIGHT + 0.5, 7).translate(
        0,
        (POLE_HEIGHT - 0.5) / 2,
        0,
      ),
      pole,
      GRAIN.wood,
    ),
    paint(
      new THREE.CylinderGeometry(0.155, 0.16, 1.2, 7).translate(0, 0.35, 0),
      srgb(0x3b3029),
    ),
    paint(block(1.8, 0.12, 0.12, 0, 7.5, 0.14), pole, GRAIN.wood),
    // Braces from the pole's face up to the underside of the arm
    ...[-1, 1].map((side) =>
      paint(
        limb(
          new THREE.Vector3(side * 0.06, 6.85, 0.1),
          new THREE.Vector3(side * 0.62, 7.46, 0.14),
          0.028,
          0.028,
          5,
        ),
        IRON,
      ),
    ),
  ];
  for (const [x, y] of POLE_WIRES) {
    const onTop = x === 0;
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.04, 0.07, 0.2, 8).translate(
          x,
          y - 0.1,
          onTop ? 0 : 0.14,
        ),
        insulator,
      ),
      paint(
        new THREE.CylinderGeometry(0.02, 0.02, 0.06, 5).translate(
          x,
          y - 0.22,
          onTop ? 0 : 0.14,
        ),
        IRON,
      ),
    );
  }
  return merge(parts);
}

/**
 * How to turn each pole of a line (`rotation.y`) so its crossarm stands
 * square to the line: the same frames the wires are strung from.
 */
export function poleTurns(poles: GroundPoint[]): number[] {
  return frames(poles).map((f) => Math.atan2(f.tx, f.tz));
}

/**
 * The wires of a line of poles, `poles` being each pole's foot on the
 * ground, the poles turned by `poleTurns`: three cables per span, sagging
 * by 2 % of the span, each a thin three-sided tube.
 */
export function wires(poles: GroundPoint[]): THREE.BufferGeometry {
  const turns = poleTurns(poles);
  const positions: number[] = [];
  const colours: number[] = [];
  const attach = (i: number, [x, y, z]: [number, number, number]) => {
    const c = Math.cos(turns[i]);
    const s = Math.sin(turns[i]);
    // The insulators on the arm sit 0.14 m off the pole, on its +z side
    const lz = (x === 0 ? 0 : 0.14) + z;
    return new THREE.Vector3(
      poles[i][0] + x * c + lz * s,
      poles[i][1] + y,
      poles[i][2] - x * s + lz * c,
    );
  };
  const r = 0.025;
  const sides = [0, 1, 2].map((k) => (k / 3) * Math.PI * 2);
  for (let i = 0; i + 1 < poles.length; i += 1)
    for (const offset of POLE_WIRES) {
      const a = attach(i, offset);
      const b = attach(i + 1, offset);
      const sag = a.distanceTo(b) * 0.02;
      const segments = 8;
      const along = b.clone().sub(a).normalize();
      const side = new THREE.Vector3(-along.z, 0, along.x).normalize();
      const up = new THREE.Vector3().crossVectors(side, along).normalize();
      const point = (t: number) =>
        a
          .clone()
          .lerp(b, t)
          .add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0));
      for (let k = 0; k < segments; k += 1) {
        const p0 = point(k / segments);
        const p1 = point((k + 1) / segments);
        const corner = (p: THREE.Vector3, q: number) =>
          p
            .clone()
            .addScaledVector(side, Math.cos(sides[q]) * r)
            .addScaledVector(up, Math.sin(sides[q]) * r);
        for (let q = 0; q < 3; q += 1) {
          const n = (q + 1) % 3;
          for (const v of [
            corner(p0, q),
            corner(p1, q),
            corner(p1, n),
            corner(p0, q),
            corner(p1, n),
            corner(p0, n),
          ]) {
            positions.push(v.x, v.y, v.z);
            colours.push(CABLE.r, CABLE.g, CABLE.b);
          }
        }
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return paint(g, CABLE);
}

/** Samples for the catalogue: a short stretch of each run */
function sampleLine(length: number, bend: number, rise = 0): GroundPoint[] {
  return Array.from({ length: Math.round(length / 2) + 1 }, (_, i) => {
    const t = (i * 2) / length;
    return [
      -length / 2 + i * 2,
      Math.sin(t * Math.PI) * rise,
      Math.sin(t * Math.PI) * bend,
    ];
  });
}

/** A model raised for the catalogue, whose ground hides what is under y = 0 */
function lifted(geometry: THREE.BufferGeometry, by: number) {
  const m = mesh(geometry);
  m.position.y = by;
  return m;
}

function poleLine() {
  const poles: GroundPoint[] = [
    [-36, 0, 0],
    [0, 0.5, 4],
    [36, 0, 0],
  ];
  const turns = poleTurns(poles);
  const group = new THREE.Group();
  poles.forEach((p, i) => {
    const m = mesh(utilityPole());
    m.position.set(...p);
    m.rotation.y = turns[i];
    group.add(m);
  });
  group.add(mesh(wires(poles)));
  return group;
}

// ---------------------------------------------------------------------------
// Signs

/** Sign faces, cached by what they say: a village's signs share one texture */
const signFaces = new Map<string, THREE.Material>();

function signFace(
  key: string,
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D, w: number, h: number) => void,
  transparent = false,
) {
  let material = signFaces.get(key);
  if (!material) {
    const w = 512;
    const h = Math.round((512 * height) / width);
    material = new THREE.MeshStandardMaterial({
      map: canvasTexture(w, h, (context) => draw(context, w, h)),
      roughness: 0.6,
      alphaTest: transparent ? 0.5 : 0,
      transparent: false,
    });
    signFaces.set(key, material);
  }
  return material;
}

/** A round galvanised post from the ground to `height` */
const signPost = (x: number, height: number, z = 0) =>
  paint(
    new THREE.CylinderGeometry(0.04, 0.045, height + 0.3, 8).translate(
      x,
      (height - 0.3) / 2,
      z,
    ),
    GALVANISED,
  );

/** Text shrunk until it fits a width */
function fitText(
  context: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  max: number,
) {
  let px = size;
  context.font = `${weight} ${px}px system-ui, sans-serif`;
  while (context.measureText(text).width > max && px > 10) {
    px -= 2;
    context.font = `${weight} ${px}px system-ui, sans-serif`;
  }
  return px;
}

/**
 * The French town sign at a village's entry: white, a red border, the
 * name in black capitals; the end sign has a red bar across. Two posts,
 * the face towards +z, the back galvanised.
 */
export function villageSign(name: string, end = false): THREE.Object3D {
  const width = Math.min(2.2, Math.max(1.2, 0.7 + name.length * 0.1));
  const height = 0.55;
  const y = 1.5;
  const group = new THREE.Group();
  group.add(
    mesh(
      merge([
        paint(block(width, height, 0.03, 0, y, -0.015), GALVANISED),
        signPost(-width / 2 + 0.18, y + height, -0.06),
        signPost(width / 2 - 0.18, y + height, -0.06),
      ]),
    ),
  );
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    signFace(`town:${name}:${end}`, width, height, (c, w, h) => {
      c.fillStyle = '#fbfbf6';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#d42a26';
      c.lineWidth = h * 0.11;
      c.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16);
      c.fillStyle = '#16161a';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      fitText(c, name.toUpperCase(), 800, h * 0.42, w - h * 0.5);
      c.fillText(name.toUpperCase(), w / 2, h / 2 + h * 0.02);
      if (end) {
        c.strokeStyle = '#d42a26';
        c.lineWidth = h * 0.1;
        c.beginPath();
        // Corner to corner of the red border, into it at both ends
        c.lineCap = 'butt';
        c.moveTo(h * 0.06, h * 0.94);
        c.lineTo(w - h * 0.06, h * 0.06);
        c.stroke();
      }
    }),
  );
  // A centimetre proud of the panel: no flicker between the two at a distance
  face.position.set(0, y + height / 2, 0.01);
  group.add(face);
  return group;
}

/**
 * A French direction sign at a junction: one white arrow-ended panel per
 * destination, black name and distance, stacked on a post; each panel
 * points left or right. The faces look towards +z.
 */
export function signpost(
  lines: { name: string; km: number; side: 'left' | 'right' }[],
): THREE.Object3D {
  const group = new THREE.Group();
  const panelW = 1.7;
  const panelH = 0.32;
  const top = 2.5;
  const parts: THREE.BufferGeometry[] = [signPost(0, top + 0.1, -0.06)];
  lines.forEach((line, i) => {
    const dir = line.side === 'right' ? 1 : -1;
    const y = top - i * (panelH + 0.06) - panelH;
    // The panel: a rectangle ending in a point, centred on the post
    const shape = new THREE.Shape();
    const tip = 0.22;
    shape.moveTo((-dir * panelW) / 2, 0);
    shape.lineTo((dir * panelW) / 2, 0);
    shape.lineTo((dir * panelW) / 2 + dir * tip, panelH / 2);
    shape.lineTo((dir * panelW) / 2, panelH);
    shape.lineTo((-dir * panelW) / 2, panelH);
    shape.closePath();
    parts.push(
      paint(
        new THREE.ExtrudeGeometry(shape, {
          depth: 0.025,
          bevelEnabled: false,
        }).translate(0, y, -0.03),
        srgb(0xf7f7f2),
      ),
    );
    const label = `${line.name}`;
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(panelW, panelH),
      signFace(`dir:${label}:${line.km}`, panelW, panelH, (c, w, h) => {
        c.fillStyle = '#f7f7f2';
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#1b1b1f';
        c.lineWidth = 4;
        c.strokeRect(5, 5, w - 10, h - 10);
        c.fillStyle = '#1b1b1f';
        c.textBaseline = 'middle';
        c.textAlign = 'left';
        fitText(c, label, 700, h * 0.56, w * 0.72);
        c.fillText(label, h * 0.35, h / 2 + 2);
        c.textAlign = 'right';
        c.font = `700 ${h * 0.56}px system-ui, sans-serif`;
        c.fillText(String(line.km), w - h * 0.35, h / 2 + 2);
      }),
    );
    face.position.set(0, y + panelH / 2, 0.0);
    group.add(face);
  });
  group.add(mesh(merge(parts)));
  return group;
}

/**
 * A hairpin's chevron board: red chevrons on white, on two posts, pointing
 * along +x (or -x with direction -1), the way the road turns. One geometry,
 * no texture: a col's dozens of them cost one draw each.
 */
export function chevronSignGeometry(direction: 1 | -1 = 1) {
  const width = 1.2;
  const height = 0.42;
  const y = 1.1;
  const red = srgb(0xd2302a);
  const parts: THREE.BufferGeometry[] = [
    paint(softBlock(width, height, 0.04, 0.015, 0, y, -0.02), srgb(0xf8f8f4)),
    paint(
      block(width - 0.04, height - 0.04, 0.02, 0, y + 0.02, -0.045),
      GALVANISED,
    ),
    signPost(-0.4, y + height, -0.08),
    signPost(0.4, y + height, -0.08),
  ];
  for (let k = 0; k < 3; k += 1) {
    const cx = (k - 1) * 0.36;
    const chevron = new THREE.Shape();
    const a = 0.1;
    const t = 0.1;
    const half = height / 2 - 0.05;
    chevron.moveTo(-a, -half);
    chevron.lineTo(-a + t, -half);
    chevron.lineTo(a + t, 0);
    chevron.lineTo(-a + t, half);
    chevron.lineTo(-a, half);
    chevron.lineTo(a, 0);
    chevron.closePath();
    const g = new THREE.ExtrudeGeometry(chevron, {
      depth: 0.01,
      bevelEnabled: false,
    });
    if (direction < 0) g.rotateY(Math.PI).translate(0, 0, 0.01);
    parts.push(paint(g.translate(cx, y + height / 2, 0.02), red));
  }
  return merge(parts);
}

export const chevronSign = (direction: 1 | -1 = 1): THREE.Object3D =>
  mesh(chevronSignGeometry(direction));

/** A warning triangle with the gradient: "10%" on a post, facing +z */
export function gradientSign(percent: number): THREE.Object3D {
  const side = 0.9;
  const height = (side * Math.sqrt(3)) / 2;
  const y = 1.7;
  const group = new THREE.Group();
  const triangle = new THREE.Shape();
  triangle.moveTo(-side / 2, 0);
  triangle.lineTo(side / 2, 0);
  triangle.lineTo(0, height);
  triangle.closePath();
  group.add(
    mesh(
      merge([
        paint(
          new THREE.ExtrudeGeometry(triangle, {
            depth: 0.02,
            bevelEnabled: false,
          }).translate(0, y, -0.025),
          GALVANISED,
        ),
        signPost(0, y + height * 0.6, -0.06),
      ]),
    ),
  );
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(side, height),
    signFace(
      `grade:${percent}`,
      side,
      height,
      (c, w, h) => {
        c.clearRect(0, 0, w, h);
        const path = (inset: number) => {
          c.beginPath();
          c.moveTo(inset * 1.7, h - inset);
          c.lineTo(w - inset * 1.7, h - inset);
          c.lineTo(w / 2, inset * 2);
          c.closePath();
        };
        c.lineJoin = 'round';
        c.fillStyle = '#d42a26';
        c.strokeStyle = '#d42a26';
        c.lineWidth = 18;
        path(10);
        c.fill();
        c.stroke();
        c.fillStyle = '#fbfbf6';
        path(62);
        c.fill();
        c.fillStyle = '#16161a';
        c.textAlign = 'center';
        c.textBaseline = 'alphabetic';
        c.font = `800 ${h * 0.24}px system-ui, sans-serif`;
        c.fillText(`${percent}%`, w / 2, h * 0.8);
        // The slope, as drawn on the real sign
        c.beginPath();
        c.moveTo(w * 0.36, h * 0.56);
        c.lineTo(w * 0.64, h * 0.56);
        c.lineTo(w * 0.64, h * 0.42);
        c.closePath();
        c.fill();
      },
      true,
    ),
  );
  face.position.set(0, y + height / 2, 0.0);
  group.add(face);
  return group;
}

// ---------------------------------------------------------------------------
// Village furniture

const CAST_IRON = srgb(0x23392f);

/** A park bench: cast-iron ends, wooden slats; the sitter faces +z */
export function bench(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-0.75, 0.75]) {
    parts.push(
      paint(block(0.06, 0.45, 0.5, x, 0, 0.02), CAST_IRON),
      paint(block(0.06, 0.5, 0.06, x, 0.42, -0.25).rotateX(0), CAST_IRON),
      paint(block(0.08, 0.04, 0.58, x, 0, 0.0), CAST_IRON),
    );
  }
  for (let k = 0; k < 3; k += 1)
    parts.push(
      paint(block(1.8, 0.04, 0.13, 0, 0.45, 0.2 - k * 0.15), WOOD, GRAIN.wood),
    );
  for (let k = 0; k < 2; k += 1)
    parts.push(
      paint(
        block(1.8, 0.12, 0.035, 0, 0.6 + k * 0.17, -0.27),
        WOOD,
        GRAIN.wood,
      ),
    );
  return merge(parts);
}

/** A village bus stop: plastered walls, a tiled roof, a bench, the sign */
export function busShelter(): THREE.BufferGeometry {
  const wall = WALLS[1];
  // The roof's underside falls to the front: y = 2.478 - 0.224 z
  const pitch = 0.22;
  const under = (z: number) =>
    2.55 - 0.07 / Math.cos(pitch) - Math.tan(pitch) * z;
  // Walls rise a few centimetres into the roof slab: no gap, nothing through
  const top = (z: number) => under(z) + 0.04;
  const parts: THREE.BufferGeometry[] = [
    paint(block(3.2, 0.12, 1.8, 0, -0.05, 0), STONE_DARK, GRAIN.stone),
    // Between the side walls, not overlapping them
    paint(block(2.6, top(-0.8), 0.2, 0, 0, -0.7), wall, GRAIN.plaster),
  ];
  // Side walls cut to the roof's slope
  for (const x of [-1.4, 1.4]) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.8, 0);
    shape.lineTo(0.5, 0);
    shape.lineTo(0.5, top(0.5));
    shape.lineTo(-0.8, top(-0.8));
    shape.lineTo(-0.8, 0);
    const side = new THREE.ExtrudeGeometry(shape, {
      depth: 0.2,
      bevelEnabled: false,
    });
    // Its profile in z (shape x) and y, its thickness along x
    side.rotateY(-Math.PI / 2).translate(x + 0.1, 0, 0);
    parts.push(paint(side, wall, GRAIN.plaster));
  }
  // A lean-to roof of tiles, falling to the front
  const roof = block(3.5, 0.14, 1.9, 0, 0, 0);
  roof.rotateX(pitch).translate(0, 2.55, 0);
  parts.push(paint(roof, ROOFS[0], GRAIN.tiles));
  parts.push(
    paint(
      block(3.5, 0.18, 0.06, 0, 2.2, 0.9),
      wall.clone().multiplyScalar(0.85),
      GRAIN.wood,
    ),
  );
  // The bench inside
  parts.push(
    paint(block(2.4, 0.06, 0.4, 0, 0.45, -0.38), WOOD, GRAIN.wood),
    paint(block(0.06, 0.45, 0.35, -1.0, 0, -0.4), CAST_IRON),
    paint(block(0.06, 0.45, 0.35, 1.0, 0, -0.4), CAST_IRON),
  );
  // The stop's sign on its pole
  parts.push(
    signPost(2.35, 2.6, 0.5),
    paint(block(0.5, 0.5, 0.04, 2.35, 2.15, 0.53), srgb(0x2f6fb5)),
    paint(block(0.36, 0.12, 0.05, 2.35, 2.33, 0.54), srgb(0xf6f1e4)),
    paint(block(0.36, 0.08, 0.05, 2.35, 2.21, 0.54), srgb(0xf6c33a)),
  );
  return merge(parts);
}

/** A Provençal street lamp: a fluted iron post, a six-sided lantern */
export function lampPost(): THREE.BufferGeometry {
  const glow = srgb(0xffe2a0);
  return merge([
    paint(
      new THREE.CylinderGeometry(0.17, 0.22, 0.5, 8).translate(0, 0.2, 0),
      CAST_IRON,
    ),
    paint(
      new THREE.CylinderGeometry(0.055, 0.08, 3.0, 8).translate(0, 1.95, 0),
      CAST_IRON,
    ),
    paint(
      new THREE.CylinderGeometry(0.12, 0.08, 0.2, 6).translate(0, 3.5, 0),
      CAST_IRON,
    ),
    paint(
      new THREE.CylinderGeometry(0.24, 0.16, 0.55, 6).translate(0, 3.88, 0),
      glow,
    ),
    // Its frame: six iron ribs
    ...Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2;
      return paint(
        block(0.025, 0.56, 0.025, 0, -0.28, 0)
          .rotateX(0.145)
          .translate(0, 3.88, 0.2)
          .rotateY(a),
        CAST_IRON,
      );
    }),
    paint(
      new THREE.ConeGeometry(0.33, 0.28, 6).translate(0, 4.29, 0),
      CAST_IRON,
    ),
    paint(
      new THREE.SphereGeometry(0.06, 6, 4).translate(0, 4.47, 0),
      CAST_IRON,
    ),
  ]);
}

/** A café's terrace: bistro tables, cane chairs, two square parasols */
/** The island's cars: small, rounded, in the colours of the south */
export const CAR_COLOURS = [
  0xf2f0ea, 0xc8372d, 0x2f6f9e, 0xe8c547, 0xb9bcc2, 0x2f5a3c,
] as const;

/** A closed skin over rings of points, front to back, its ends capped */
function skin(rings: [number, number, number][][]): THREE.BufferGeometry {
  const sides = rings[0].length;
  const index: number[] = [];
  for (let r = 0; r + 1 < rings.length; r += 1)
    for (let i = 0; i < sides; i += 1) {
      const a = r * sides + i;
      const b = r * sides + ((i + 1) % sides);
      index.push(a, b, a + sides, b, b + sides, a + sides);
    }
  for (let i = 1; i + 1 < sides; i += 1) {
    const last = (rings.length - 1) * sides;
    index.push(0, i + 1, i, last, last + i, last + i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(rings.flat(2), 3),
  );
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * A small hatchback, parked: a rounded body whose bonnet slopes to the
 * lamps, a glasshouse leaning in under its roof, painted pillars, wheels
 * in dark arches, lamps front and back. Its nose to +z, its wheels on
 * y = 0
 */
export function car(variant: number): THREE.BufferGeometry {
  const body = srgb(CAR_COLOURS[variant % CAR_COLOURS.length]);
  const black = srgb(0x17181b);
  const chrome = srgb(0xb8bcc2);
  // The body, from tail to nose: z, half its width, its top, its underside
  const stations = [
    [-1.95, 0.6, 0.72, 0.4],
    [-1.86, 0.77, 0.88, 0.3],
    [-1.5, 0.84, 0.94, 0.25],
    [0.3, 0.86, 0.94, 0.22],
    [1.35, 0.84, 0.84, 0.24],
    [1.75, 0.79, 0.75, 0.27],
    [1.92, 0.69, 0.64, 0.31],
    [1.97, 0.52, 0.55, 0.36],
  ];
  const shell = skin(
    stations.map(([z, w, top, under]) => {
      const side: [number, number][] = [
        [0.86 * w, under],
        [0.98 * w, under + 0.09],
        [w, (under + top) / 2],
        [0.97 * w, top - 0.11],
        [0.84 * w, top - 0.02],
      ];
      return [
        ...side.map(([x, y]) => [x, y, z] as [number, number, number]),
        [0, top + 0.012, z] as [number, number, number],
        ...[...side]
          .reverse()
          .map(([x, y]) => [-x, y, z] as [number, number, number]),
      ];
    }),
  );
  // The glasshouse, from the waist up: height, middle, half length, half width
  const around = 12;
  const level = ([y, z, l, w]: number[], out = 0) =>
    Array.from({ length: around }, (_, i) => {
      const a = (-(i + 0.5) / around) * Math.PI * 2;
      const c = Math.cos(a);
      const n = Math.sin(a);
      return [
        Math.sign(c) * Math.abs(c) ** 0.5 * (w + out),
        y,
        z + Math.sign(n) * Math.abs(n) ** 0.5 * (l + out),
      ] as [number, number, number];
    });
  const waist = [0.9, -0.42, 1.3, 0.79];
  const eaves = [1.36, -0.5, 0.88, 0.67];
  const glasshouse = skin([level(waist), level(eaves)]);
  const roof = skin([
    level(eaves, 0.012),
    level([1.42, -0.5, 0.83, 0.62]),
    level([1.45, -0.5, 0.6, 0.42]),
  ]);
  const low = level(waist, 0.004);
  const high = level(eaves, 0.004);
  const at = (p: [number, number, number]) => new THREE.Vector3(...p);
  const parts: THREE.BufferGeometry[] = [
    paint(shell, body),
    paint(glasshouse, GLASS),
    paint(roof, body),
    // The pillars: at the four corners, and one between the doors
    ...[1, 4, 7, 10].map((i) =>
      paint(limb(at(low[i]), at(high[i]), 0.045, 0.035, 4, undefined, 1), body),
    ),
    ...[-1, 1].map((x) =>
      paint(
        limb(
          new THREE.Vector3(x * 0.785, 0.9, -0.42),
          new THREE.Vector3(x * 0.67, 1.36, -0.46),
          0.035,
          0.03,
          4,
          undefined,
          1,
        ),
        black,
      ),
    ),
    // Bumpers
    paint(softBlock(1.42, 0.15, 0.2, 0.05, 0, 0.3, 1.9), black),
    paint(softBlock(1.5, 0.15, 0.2, 0.05, 0, 0.32, -1.87), black),
    // Lamps: white in front, red behind, turned round the corners
    ...[-1, 1].flatMap((side) => [
      paint(
        block(0.26, 0.1, 0.1, 0, 0, 0)
          .rotateY(side * 0.35)
          .translate(side * 0.47, 0.5, 1.93),
        srgb(0xf4f1e2),
      ),
      paint(
        block(0.2, 0.2, 0.08, 0, 0, 0)
          .rotateY(side * -0.5)
          .translate(side * 0.68, 0.6, -1.87),
        srgb(0xb3241e),
      ),
    ]),
    // The number plates
    paint(block(0.5, 0.11, 0.02, 0, 0.32, 2.0), srgb(0xf2f0ea)),
    paint(block(0.5, 0.11, 0.02, 0, 0.5, -1.97), srgb(0xf2f0ea)),
  ];
  // Wheels: a dark arch, the tyre standing out of it, the rim on its face
  for (const x of [-1, 1])
    for (const z of [-1.2, 1.24]) {
      const face = (r: number, segments: number, out: number) =>
        new THREE.CircleGeometry(r, segments)
          .rotateY((x * Math.PI) / 2)
          .translate(x * out, 0.31, z);
      parts.push(
        paint(face(0.38, 12, 0.868), srgb(0x0c0d0f)),
        paint(
          new THREE.CylinderGeometry(0.31, 0.31, 0.2, 12, 1, true)
            .rotateZ(Math.PI / 2)
            .translate(x * 0.79, 0.31, z),
          black,
        ),
        paint(face(0.31, 12, 0.89), black),
        paint(face(0.2, 8, 0.895), chrome),
      );
    }
  // Mirrors
  for (const x of [-1, 1])
    parts.push(paint(block(0.16, 0.1, 0.09, x * 0.88, 0.93, 0.52), body));
  return merge(parts);
}

export function cafeTerrace(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const canvas = [
    srgb(0xf3ead6),
    srgb(0xc23a33),
    srgb(0x2f6f9e),
    srgb(0x3f7a52),
  ][Math.floor(random() * 4)];
  const cane = srgb(0xb8854a);
  const parts: THREE.BufferGeometry[] = [];
  const chair = (x: number, z: number, facing: number) => {
    const c: THREE.BufferGeometry[] = [
      block(0.42, 0.05, 0.42, 0, 0.44, 0),
      block(0.42, 0.42, 0.04, 0, 0.49, -0.2),
    ];
    for (const lx of [-0.18, 0.18])
      for (const lz of [-0.18, 0.18])
        c.push(block(0.03, 0.44, 0.03, lx, 0, lz));
    return c.map((g) =>
      paint(g.rotateY(facing).translate(x, 0, z), cane, GRAIN.wood),
    );
  };
  for (const tx of [-2.1, 0, 2.1]) {
    const tz = (random() - 0.5) * 0.4;
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.2, 0.24, 0.04, 10).translate(tx, 0.02, tz),
        IRON,
      ),
      paint(
        new THREE.CylinderGeometry(0.03, 0.03, 0.72, 6).translate(tx, 0.38, tz),
        IRON,
      ),
      paint(
        new THREE.CylinderGeometry(0.34, 0.34, 0.03, 14).translate(
          tx,
          0.75,
          tz,
        ),
        srgb(0xeeeae0),
      ),
      ...chair(tx, tz + 0.58, Math.PI),
      ...chair(tx, tz - 0.58, 0),
    );
    // A glass and a carafe on some tables
    if (random() < 0.6)
      parts.push(
        paint(
          new THREE.CylinderGeometry(0.03, 0.025, 0.1, 6).translate(
            tx + 0.1,
            0.81,
            tz,
          ),
          srgb(0xd8ecf0),
        ),
      );
  }
  for (const px of [-1.05, 1.05]) {
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.035, 0.035, 2.5, 6).translate(px, 1.25, 0),
        WOOD,
        GRAIN.wood,
      ),
      paint(
        new THREE.CylinderGeometry(0.22, 0.26, 0.12, 8).translate(px, 0.06, 0),
        IRON,
      ),
      paint(
        new THREE.ConeGeometry(1.55, 0.45, 4, 1, true)
          .rotateY(Math.PI / 4)
          .translate(px, 2.42, 0),
        canvas,
        GRAIN.cloth,
      ),
    );
    // The valance round its edge
    for (let k = 0; k < 4; k += 1)
      parts.push(
        paint(
          block(2.18, 0.16, 0.02, 0, 0, 1.09)
            .rotateY((k * Math.PI) / 2)
            .translate(px, 2.04, 0),
          canvas.clone().multiplyScalar(0.9),
          GRAIN.cloth,
        ),
      );
  }
  return merge(parts);
}

// ---------------------------------------------------------------------------
// The beach

const BEACH_COLOURS = [0x2f7fc1, 0xe2483a, 0x3a9a6a, 0xf2b632, 0x8a64a8].map(
  srgb,
);

/** A striped beach hut on a little deck, its door to +z */
export function beachHut(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const colour = BEACH_COLOURS[Math.floor(random() * BEACH_COLOURS.length)];
  const white = srgb(0xf7f3ea);
  const W = 1.9;
  const H = 2.1;
  const parts: THREE.BufferGeometry[] = [
    paint(block(2.4, 0.15, 2.6, 0, 0, 0.25), WOOD, GRAIN.wood),
    paint(block(W, H, W, 0, 0.15, 0), white, GRAIN.wood),
  ];
  // Every other plank painted, a little proud of the white
  const planks = 8;
  for (let k = 0; k < planks; k += 2) {
    const u = -W / 2 + ((k + 0.5) * W) / planks;
    for (const side of [-1, 1]) {
      if (!(side > 0 && Math.abs(u) < 0.55))
        parts.push(
          paint(
            block(W / planks, H, 0.02, u, 0.15, side * (W / 2 + 0.01)),
            colour,
            GRAIN.wood,
          ),
        );
      parts.push(
        paint(
          block(0.02, H, W / planks, side * (W / 2 + 0.01), 0.15, u),
          colour,
          GRAIN.wood,
        ),
      );
    }
  }
  // The door, and a little window in it
  parts.push(
    paint(
      block(1.0, 1.8, 0.04, 0, 0.17, W / 2 + 0.02),
      colour.clone().multiplyScalar(0.85),
      GRAIN.wood,
    ),
    paint(block(0.4, 0.3, 0.05, 0, 1.35, W / 2 + 0.03), GLASS),
  );
  // A pitched roof, white with coloured barge boards
  const rise = 0.6;
  const roof = new THREE.BufferGeometry();
  const e = W / 2 + 0.15;
  const y0 = H + 0.15;
  roof.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        [-e, y0, e],
        [e, y0, e],
        [0, y0 + rise, e],
        [e, y0, -e],
        [-e, y0, -e],
        [0, y0 + rise, -e],
        [-e, y0, -e],
        [-e, y0, e],
        [0, y0 + rise, e],
        [-e, y0, -e],
        [0, y0 + rise, e],
        [0, y0 + rise, -e],
        [e, y0, e],
        [e, y0, -e],
        [0, y0 + rise, -e],
        [e, y0, e],
        [0, y0 + rise, -e],
        [0, y0 + rise, e],
      ].flat(),
      3,
    ),
  );
  roof.computeVertexNormals();
  const colours = new Float32Array(18 * 3);
  for (let i = 0; i < 18; i += 1) {
    const c = i < 6 ? white : colour;
    colours.set([c.r, c.g, c.b], i * 3);
  }
  roof.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  parts.push(paint(roof, colour, GRAIN.wood));
  return merge(parts);
}

/** A beach parasol, gores in two colours, leaning a little */
export function beachParasol(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const colour = BEACH_COLOURS[Math.floor(random() * BEACH_COLOURS.length)];
  const white = srgb(0xf7f3ea);
  const canopy = new THREE.ConeGeometry(1.15, 0.42, 8, 1, true).toNonIndexed();
  const positions = canopy.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i += 3) {
    let x = 0;
    let z = 0;
    for (let k = 0; k < 3; k += 1) {
      x += positions.getX(i + k);
      z += positions.getZ(i + k);
    }
    const gore = Math.floor((Math.atan2(x, z) + Math.PI) / (Math.PI / 4));
    const c = gore % 2 ? white : colour;
    for (let k = 0; k < 3; k += 1) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  canopy.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  canopy.computeVertexNormals();
  const lean = (random() - 0.5) * 0.2;
  return merge([
    paint(
      new THREE.CylinderGeometry(0.025, 0.025, 2.6, 6).translate(0, 1.0, 0),
      white,
    ),
    paint(canopy.translate(0, 2.1, 0), colour, GRAIN.cloth),
    paint(new THREE.SphereGeometry(0.05, 6, 4).translate(0, 2.33, 0), WOOD),
  ]).rotateZ(lean);
}

/** A sun lounger, its back raised, facing +z */
export function sunbed(): THREE.BufferGeometry {
  const frame = srgb(0xf2efe8);
  const cushion = srgb(0x3d8fc4);
  // The backrest, hinged at the cushion's head and raised behind it
  const back = block(0.62, 0.08, 0.7, 0, 0, -0.35)
    .rotateX(0.75)
    .translate(0, 0.38, -0.36);
  return merge([
    paint(block(0.62, 0.06, 1.3, 0, 0.32, 0.25), frame),
    paint(block(0.58, 0.07, 1.25, 0, 0.38, 0.25), cushion),
    paint(back, cushion),
    ...[-0.27, 0.27].flatMap((x) => [
      paint(block(0.04, 0.32, 0.04, x, 0, 0.85), frame),
      paint(block(0.04, 0.32, 0.04, x, 0, -0.35), frame),
      // Its prop
      paint(block(0.04, 0.72, 0.04, x, 0, -0.75), frame),
    ]),
  ]);
}

// ---------------------------------------------------------------------------
// Viewpoints, huts and the harbour

/**
 * A viewpoint: a paved lay-by behind a curved low wall, a bench and a coin
 * telescope looking out to +z, a board telling what is out there.
 */
export function belvedere(): THREE.BufferGeometry {
  const arc: GroundPoint[] = Array.from({ length: 13 }, (_, i) => {
    const a = -1.05 + (i / 12) * 2.1;
    return [Math.sin(a) * 5, 0, Math.cos(a) * 5 - 2];
  });
  const parts: THREE.BufferGeometry[] = [
    stoneWall(arc, 0.85),
    paint(
      new THREE.CircleGeometry(4.75, 28)
        .rotateX(-Math.PI / 2)
        .translate(0, 0.03, -2),
      srgb(0xd9ccaf),
      GRAIN.stone,
    ),
    bench().translate(-1.2, 0, 0.6),
  ];
  // The telescope: a post, a head, a tube looking out
  const tx = 1.8;
  const tz = 1.6;
  parts.push(
    paint(
      new THREE.CylinderGeometry(0.07, 0.12, 1.1, 8).translate(tx, 0.55, tz),
      CAST_IRON,
    ),
    paint(block(0.3, 0.3, 0.3, tx, 1.1, tz), CAST_IRON),
    paint(
      new THREE.CylinderGeometry(0.1, 0.13, 0.7, 10)
        .rotateX(Math.PI / 2 - 0.15)
        .translate(tx, 1.35, tz + 0.1),
      srgb(0x2d6b8f),
    ),
  );
  // The board, slanted like a lectern
  const board = block(1.2, 0.8, 0.06, 0, -0.4, 0)
    .rotateX(-0.6)
    .translate(-2.6, 1.2, 1.2);
  const inset = block(1.08, 0.68, 0.02, 0, -0.34, 0.04)
    .rotateX(-0.6)
    .translate(-2.6, 1.2, 1.2);
  parts.push(
    paint(board, WOOD, GRAIN.wood),
    paint(inset, srgb(0xe9dfc4)),
    paint(block(0.08, 0.95, 0.08, -3.1, 0, 1.05), WOOD, GRAIN.wood),
    paint(block(0.08, 0.95, 0.08, -2.1, 0, 1.05), WOOD, GRAIN.wood),
  );
  return merge(parts);
}

/**
 * A mountain refuge: a stone ground floor, a wooden upper floor with a
 * balcony to the front, red and white shutters, a stone-slab roof, a flag,
 * a table and benches outside. 10 × 8 m, centred.
 */
export function refuge(): THREE.BufferGeometry {
  const W = 10;
  const D = 8;
  const stone = srgb(0xb8ad9a);
  const timber = srgb(0x8a5a36);
  const slabs = srgb(0x7d7469);
  const red = srgb(0xc23a33);
  const white = srgb(0xf4efe4);
  const parts: THREE.BufferGeometry[] = [
    paint(block(W, 4, D, 0, -1, 0), stone, GRAIN.stone),
    paint(block(W + 0.1, 2.7, D + 0.1, 0, 3, 0), timber, GRAIN.wood),
    tiledRoof(W, D, 2.6, slabs, timber, 5.7, { gable: GRAIN.wood }),
  ];
  // Windows with red and white shutters on both floors, front and back
  const random = rng(77);
  for (const facing of [1, -1] as const)
    for (const [x, y] of [
      [-3, 0.9],
      [3, 0.9],
      [-3, 3.6],
      [0, 3.6],
      [3, 3.6],
    ]) {
      if (facing === 1 && x === 0 && y < 1) continue;
      const z = facing * (D / 2 + (y > 2 ? 0.05 : 0));
      parts.push(...windowParts(x, y, z, facing, red, random));
      // White chevrons on the red shutters
      for (const side of [-1, 1])
        parts.push(
          paint(
            block(0.3, 0.08, 0.02, x + side * 0.83, y + 0.6, z + facing * 0.09),
            white,
          ),
        );
    }
  // The door and its step
  parts.push(
    paint(
      block(1.3, 2.3, 0.12, 0, 0, D / 2 + 0.03),
      timber.clone().multiplyScalar(0.75),
      GRAIN.wood,
    ),
    paint(block(2.0, 0.2, 0.8, 0, -0.05, D / 2 + 0.4), stone, GRAIN.stone),
    // The name board over the door
    paint(
      block(2.4, 0.45, 0.06, 0, 2.45, D / 2 + 0.04),
      timber.clone().multiplyScalar(0.6),
      GRAIN.wood,
    ),
    paint(block(2.1, 0.25, 0.02, 0, 2.55, D / 2 + 0.08), srgb(0xf0d9a8)),
  );
  // The balcony: a deck on brackets, a railing of planks
  const bz = D / 2 + 0.05;
  parts.push(
    paint(block(7, 0.14, 1.3, 0, 2.95, bz + 0.65), timber, GRAIN.wood),
  );
  for (const x of [-3.2, 0, 3.2])
    parts.push(
      paint(
        block(0.12, 0.12, 1.2, 0, 0, 0.6).rotateX(-0.6).translate(x, 2.2, bz),
        timber,
        GRAIN.wood,
      ),
    );
  for (let k = 0; k <= 28; k += 1)
    parts.push(
      paint(
        block(0.1, 0.95, 0.04, -3.45 + k * (6.9 / 28), 3.09, bz + 1.27),
        timber,
        GRAIN.wood,
      ),
    );
  for (const side of [-1, 1])
    for (let k = 0; k <= 4; k += 1)
      parts.push(
        paint(
          block(0.04, 0.95, 0.1, side * 3.48, 3.09, bz + 0.12 + k * 0.28),
          timber,
          GRAIN.wood,
        ),
      );
  parts.push(
    paint(block(7, 0.08, 0.12, 0, 4.04, bz + 1.27), timber, GRAIN.wood),
  );
  // A stone chimney through the roof
  parts.push(
    paint(block(0.9, 3.6, 0.9, 2.8, 5.5, -1.6), stone, GRAIN.stone),
    paint(block(1.1, 0.14, 1.1, 2.8, 9.1, -1.6), slabs),
  );
  // The flag on its pole
  const flag = new THREE.PlaneGeometry(1.5, 1.0, 6, 1).toNonIndexed();
  const fp = flag.getAttribute('position');
  const fc = new Float32Array(fp.count * 3);
  for (let i = 0; i < fp.count; i += 1) {
    const x = fp.getX(i);
    fp.setZ(i, Math.sin((x + 0.75) * 3.2) * 0.08 * (x + 0.75));
  }
  for (let i = 0; i < fp.count; i += 3) {
    const x = (fp.getX(i) + fp.getX(i + 1) + fp.getX(i + 2)) / 3;
    const c = x < -0.25 ? srgb(0x2b4c9b) : x < 0.25 ? white : red;
    for (let k = 0; k < 3; k += 1) fc.set([c.r, c.g, c.b], (i + k) * 3);
  }
  flag.setAttribute('color', new THREE.BufferAttribute(fc, 3));
  flag.computeVertexNormals();
  parts.push(
    paint(
      new THREE.CylinderGeometry(0.05, 0.07, 7.3, 6).translate(
        W / 2 + 1.5,
        3.35,
        D / 2 + 0.5,
      ),
      white,
    ),
    paint(flag.translate(W / 2 + 1.5 + 0.78, 6.4, D / 2 + 0.5), white),
  );
  // A table and two benches out front
  parts.push(
    paint(block(2.0, 0.08, 0.8, -3.2, 0.74, D / 2 + 2.4), timber, GRAIN.wood),
    paint(block(0.1, 0.74, 0.7, -4.0, 0, D / 2 + 2.4), timber, GRAIN.wood),
    paint(block(0.1, 0.74, 0.7, -2.4, 0, D / 2 + 2.4), timber, GRAIN.wood),
    paint(block(2.0, 0.07, 0.3, -3.2, 0.44, D / 2 + 1.7), timber, GRAIN.wood),
    paint(block(2.0, 0.07, 0.3, -3.2, 0.44, D / 2 + 3.1), timber, GRAIN.wood),
    paint(block(0.08, 0.44, 0.25, -4.0, 0, D / 2 + 1.7), timber, GRAIN.wood),
    paint(block(0.08, 0.44, 0.25, -2.4, 0, D / 2 + 1.7), timber, GRAIN.wood),
    paint(block(0.08, 0.44, 0.25, -4.0, 0, D / 2 + 3.1), timber, GRAIN.wood),
    paint(block(0.08, 0.44, 0.25, -2.4, 0, D / 2 + 3.1), timber, GRAIN.wood),
  );
  // Logs stacked against the side wall
  for (let r = 0; r < 3; r += 1)
    for (let k = 0; k < 6 - r; k += 1)
      parts.push(
        paint(
          new THREE.CylinderGeometry(0.13, 0.13, 1.6, 7)
            .rotateX(Math.PI / 2)
            .translate(
              -W / 2 - 0.2,
              0.13 + r * 0.23,
              -2.4 + k * 0.27 + r * 0.13,
            ),
          WOOD,
          GRAIN.wood,
        ),
      );
  return merge(parts);
}

/** A small harbour beacon for a mole's end: red to port, green to starboard */
export function harbourLight(colour: 'red' | 'green'): THREE.BufferGeometry {
  const paintColour = colour === 'red' ? srgb(0xc8352d) : srgb(0x2f8a4f);
  const white = srgb(0xf7f3ea);
  const tower = new THREE.LatheGeometry(
    [
      [0, 0],
      [0.75, 0],
      [0.7, 1.3],
      [0.66, 2.6],
      [0.64, 3.4],
      [0.62, 4.8],
      [0, 4.8],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    12,
  ).toNonIndexed();
  const tp = tower.getAttribute('position');
  const tc = new Float32Array(tp.count * 3);
  for (let i = 0; i < tp.count; i += 3) {
    const y = (tp.getY(i) + tp.getY(i + 1) + tp.getY(i + 2)) / 3;
    const c = y > 2.6 && y < 3.4 ? white : paintColour;
    for (let k = 0; k < 3; k += 1) tc.set([c.r, c.g, c.b], (i + k) * 3);
  }
  tower.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  tower.computeVertexNormals();
  return merge([
    paint(polygonRing(8, 1.25, 0, 0.5), STONE, GRAIN.stone),
    paint(tower.translate(0, 0.5, 0), paintColour),
    paint(
      new THREE.CylinderGeometry(0.95, 0.95, 0.12, 12).translate(0, 5.36, 0),
      IRON,
    ),
    paint(
      new THREE.TorusGeometry(0.9, 0.025, 4, 16)
        .rotateX(Math.PI / 2)
        .translate(0, 5.95, 0),
      IRON,
    ),
    ...Array.from({ length: 8 }, (_, k) =>
      paint(
        block(
          0.03,
          0.55,
          0.03,
          Math.sin((k / 8) * Math.PI * 2) * 0.9,
          5.42,
          Math.cos((k / 8) * Math.PI * 2) * 0.9,
        ),
        IRON,
      ),
    ),
    paint(
      new THREE.CylinderGeometry(0.32, 0.32, 0.7, 8).translate(0, 5.77, 0),
      colour === 'red' ? srgb(0xff7a6a) : srgb(0x8dffb0),
    ),
    paint(
      new THREE.ConeGeometry(0.42, 0.35, 8).translate(0, 6.3, 0),
      paintColour,
    ),
  ]);
}

/**
 * A village wash house: a stone basin fed by a spout, under a lean-to of
 * tiles on two pillars, its open side to +z.
 */
export function lavoir(): THREE.BufferGeometry {
  const stone = LIMESTONE.clone().multiplyScalar(0.94);
  const W = 5;
  // The roof's underside falls 0.18 m a metre to the front
  const roofAt = (z: number) => 3.15 - z * Math.sin(0.18) - 0.02;
  const profile = new THREE.Shape();
  profile.moveTo(-1.8, -0.3);
  profile.lineTo(1.2, -0.3);
  profile.lineTo(1.2, roofAt(1.2));
  profile.lineTo(-1.8, roofAt(-1.8));
  profile.closePath();
  // Drawn in (z, y), extruded along x
  const sideWall = new THREE.ExtrudeGeometry(profile, {
    depth: 0.4,
    bevelEnabled: false,
  })
    .rotateY(-Math.PI / 2)
    .translate(0.4, 0, 0);
  const parts: THREE.BufferGeometry[] = [
    paint(block(W + 0.5, 0.15, 3.6, 0, -0.05, 0.2), STONE_DARK, GRAIN.stone),
    // The back wall runs up into the roof
    paint(block(W + 0.4, 3.85, 0.4, 0, -0.3, -1.6), stone, GRAIN.stone),
    // The side walls, cut to the roof's slope
    ...[-1, 1].map((side) =>
      paint(
        sideWall.clone().translate((side * W) / 2 - 0.2, 0, 0),
        stone,
        GRAIN.stone,
      ),
    ),
  ];
  // The basin: low walls, the water, washing stones sloping in at the front
  const bx = W - 0.6;
  parts.push(
    paint(block(bx, 0.55, 0.14, 0, 0, 0.9), stone, GRAIN.stone),
    paint(block(0.14, 0.55, 2.3, -bx / 2 + 0.07, 0, -0.2), stone, GRAIN.stone),
    paint(block(0.14, 0.55, 2.3, bx / 2 - 0.07, 0, -0.2), stone, GRAIN.stone),
    paint(block(bx - 0.28, 0.02, 2.2, 0, 0.4, -0.25), WATER, GRAIN.water),
    paint(
      block(bx, 0.1, 0.5, 0, 0, 0).rotateX(0.35).translate(0, 0.5, 0.95),
      STONE,
      GRAIN.stone,
    ),
    paint(
      new THREE.CylinderGeometry(0.035, 0.035, 0.4, 6)
        .rotateX(Math.PI / 2)
        .translate(0, 1.1, -1.2),
      BRONZE,
    ),
    tube(
      [
        new THREE.Vector3(0, 1.09, -1.0),
        new THREE.Vector3(0, 0.9, -0.92),
        new THREE.Vector3(0, 0.42, -0.9),
      ],
      0.03,
      SPRAY,
      6,
      4,
    ),
  );
  // Two pillars at the front, a beam, the lean-to roof
  for (const x of [-W / 2, W / 2])
    parts.push(
      paint(block(0.4, 2.7, 0.4, x, -0.3, 1.6), stone, GRAIN.stone),
      paint(block(0.5, 0.15, 0.5, x, 2.4, 1.6), STONE, GRAIN.stone),
    );
  parts.push(paint(block(W + 0.4, 0.3, 0.3, 0, 2.5, 1.6), WOOD, GRAIN.wood));
  const roof = block(W + 1.0, 0.16, 4.2, 0, 0, 0).rotateX(0.18);
  parts.push(paint(roof.translate(0, 3.15, 0.0), ROOFS[2], GRAIN.tiles));
  return merge(parts);
}

// ---------------------------------------------------------------------------
// The farm

/** A round hay bale lying on its side, its ends showing the roll */
export function hayBale(): THREE.BufferGeometry {
  const hay = srgb(0xd2b468);
  const r = 0.75;
  // The side, bulging a little between the net's wraps
  const side = new THREE.CylinderGeometry(r, r, 1.2, 18, 3, true);
  const p = side.getAttribute('position');
  for (let i = 0; i < p.count; i += 1)
    if (Math.abs(p.getY(i)) < 0.5) {
      p.setX(i, p.getX(i) * 1.025);
      p.setZ(i, p.getZ(i) * 1.025);
    }
  side.computeVertexNormals();
  const parts = [paint(side, hay, GRAIN.straw)];
  // The ends: the roll's turns, light and dark
  for (const end of [-1, 1])
    [0.75, 0.52, 0.28].forEach((radius, turn) =>
      parts.push(
        paint(
          new THREE.CircleGeometry(radius, 14 - turn * 4)
            .rotateX((-end * Math.PI) / 2)
            .translate(0, end * (0.6 + turn * 0.012), 0),
          hay.clone().multiplyScalar(turn % 2 ? 1.02 : 0.82),
          GRAIN.straw,
        ),
      ),
    );
  return merge(parts)
    .rotateZ(Math.PI / 2)
    .translate(0, 0.72, 0);
}

/** A wooden five-bar farm gate between two posts, across x */
export function gate(): THREE.BufferGeometry {
  const wood = srgb(0x9c7a55);
  const parts: THREE.BufferGeometry[] = [
    paint(block(0.18, 1.7, 0.18, -1.65, -0.3, 0), WOOD, GRAIN.wood),
    paint(block(0.18, 1.7, 0.18, 1.65, -0.3, 0), WOOD, GRAIN.wood),
    paint(block(0.1, 1.2, 0.08, -1.5, 0.1, 0), wood, GRAIN.wood),
    paint(block(0.1, 1.2, 0.08, 1.5, 0.1, 0), wood, GRAIN.wood),
  ];
  for (let k = 0; k < 5; k += 1)
    parts.push(
      paint(block(3.0, 0.1, 0.06, 0, 0.2 + k * 0.25, 0), wood, GRAIN.wood),
    );
  parts.push(
    paint(
      // The brace, from the hinge's foot to the latch's top
      block(0.09, 3.0, 0.05, 0, -1.5, 0)
        .rotateZ(-Math.atan2(2.9, 0.95))
        .translate(0, 0.73, 0.05),
      wood,
      GRAIN.wood,
    ),
  );
  return merge(parts);
}

// ---------------------------------------------------------------------------
// The catalogue

/** Every fixed prop, by name, as the catalogue shows it */
export const PROP_MODELS: Record<
  string,
  { family: string; build: () => THREE.Object3D; far?: () => THREE.Object3D }
> = {
  ...Object.fromEntries(
    ROW_VARIANTS.filter((_, i) => i % 4 === 0 || i >= 16).map((v) => [
      v.name,
      {
        family: 'village',
        build: () => mesh(rowHouse(v.seed, v.width, v.floors, v.corner)),
        far: () => mesh(rowHouseFar(v.seed, v.width, v.floors)),
      },
    ]),
  ),
  Terrace: {
    family: 'village',
    build: () =>
      terraceSample(['Row_16', 'Row_1', 'Row_4', 'Row_0', 'Row_7', 'Row_19']),
  },
  Church_0: { family: 'village', build: () => mesh(church(1)) },
  Church_1: { family: 'village', build: () => mesh(church(2)) },
  Chapel: { family: 'landmarks', build: () => mesh(chapel()) },
  Fountain: { family: 'village', build: () => mesh(fountain()) },
  Trough: { family: 'roadside', build: () => mesh(trough()) },
  // Lifted: on the island, everything under the deck is in the ground
  Bridge: { family: 'roadside', build: () => lifted(bridge(12, 7, 3.5), 5.5) },
  BridgeLong: {
    family: 'roadside',
    build: () => lifted(bridge(30, 7, 5), 7),
  },
  StoneWall: {
    family: 'roadside',
    build: () => mesh(stoneWall(sampleLine(16, 2, 0.6), 1.1)),
  },
  Guardrail: {
    family: 'roadside',
    build: () => mesh(guardrail(sampleLine(20, 3))),
  },
  UtilityPole: { family: 'roadside', build: poleLine },
  VillageSign: { family: 'roadside', build: () => villageSign('Port-Azur') },
  VillageSignEnd: {
    family: 'roadside',
    build: () => villageSign('Port-Azur', true),
  },
  Signpost: {
    family: 'roadside',
    build: () =>
      signpost([
        { name: 'Col du Pic', km: 12, side: 'left' },
        { name: 'Port-Azur', km: 4, side: 'right' },
        { name: 'Les Plages', km: 7, side: 'right' },
      ]),
  },
  Chevrons: { family: 'roadside', build: () => chevronSign(1) },
  GradientSign: { family: 'roadside', build: () => gradientSign(10) },
  Belvedere: { family: 'roadside', build: () => mesh(belvedere()) },
  Bench: { family: 'village', build: () => mesh(bench()) },
  BusShelter: { family: 'village', build: () => mesh(busShelter()) },
  LampPost: { family: 'village', build: () => mesh(lampPost()) },
  CafeTerrace: { family: 'village', build: () => mesh(cafeTerrace(3)) },
  Car: { family: 'village', build: () => mesh(car(1)) },
  Lavoir: { family: 'village', build: () => mesh(lavoir()) },
  Refuge: { family: 'landmarks', build: () => mesh(refuge()) },
  HarbourLightRed: {
    family: 'harbour',
    build: () => mesh(harbourLight('red')),
  },
  HarbourLightGreen: {
    family: 'harbour',
    build: () => mesh(harbourLight('green')),
  },
  BeachHut_0: { family: 'beach', build: () => mesh(beachHut(1)) },
  BeachHut_1: { family: 'beach', build: () => mesh(beachHut(4)) },
  BeachParasol: { family: 'beach', build: () => mesh(beachParasol(2)) },
  Sunbed: { family: 'beach', build: () => mesh(sunbed()) },
  HayBale: { family: 'farm', build: () => mesh(hayBale()) },
  Gate: { family: 'farm', build: () => mesh(gate()) },
};
