import * as THREE from 'three';

import { rng } from '../../scene/random';
import { withAtmosphere } from './atmosphere';
import {
  type Random,
  block,
  finish,
  lump,
  merge,
  shade,
  softBlock,
  srgb,
} from './shapes';
import { islandUniforms } from './shared';

/**
 * The island's built things, in the cartoon Mediterranean of its flora:
 * lime-washed and ochre houses with tiled roofs, shutters, balconies,
 * flower boxes and awnings; a striped lighthouse; fishing boats, sailing
 * boats and dinghies; a stone quay; an inflatable start arch; col signs and
 * kilometre stones.
 *
 * Each part carries a `grain`: plaster, stone, tiles or wood. The material
 * draws that surface in its shader (mottled lime, stone courses, rows of
 * tiles, planks) from the model's own coordinates: texture without a
 * texture to load, and patterns that stay put on every instance.
 */

export const GRAIN = {
  none: 0,
  plaster: 1,
  stone: 2,
  tiles: 3,
  wood: 4,
  /** Tiles on a roof whose ridge runs along z rather than x */
  tilesAcross: 5,
} as const;
export type Grain = (typeof GRAIN)[keyof typeof GRAIN];

export const WALLS = [
  0xf4eee2, 0xf2dcae, 0xeec7a0, 0xf6e6c8, 0xe9b9a6, 0xdfe8ec, 0xf7f3ea,
].map(srgb);
export const ROOFS = [0xc6603a, 0xd2723f, 0xb9583a, 0xcf6a4a].map(srgb);
export const SHUTTERS = [
  0x3f86b8, 0x4f9a6e, 0x6fb3c8, 0x8a64a8, 0x2f7397, 0xd98a3a,
].map(srgb);
export const STONE = srgb(0xddd0b4);
export const STONE_DARK = srgb(0xb9a988);
export const GLASS = srgb(0x2b3a52);
export const IRON = srgb(0x2a2c33);
export const WOOD = srgb(0x9a6a44);
export const TERRACOTTA = srgb(0xc56a43);

/** Colours and grain on a part, ready to merge */
export function paint(
  geometry: THREE.BufferGeometry,
  colour: THREE.Color,
  grain: Grain = GRAIN.none,
) {
  const g = finish(geometry);
  const count = g.getAttribute('position').count;
  if (!g.getAttribute('color')) {
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1)
      colours.set([colour.r, colour.g, colour.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  }
  g.setAttribute(
    'grain',
    new THREE.BufferAttribute(new Float32Array(count).fill(grain), 1),
  );
  return g;
}

/**
 * A tiled roof over a w × d footprint, its ridge along x: two slopes of
 * curved tiles in rows (the corrugation is geometry), a ridge of round
 * tiles, gable ends in the wall's colour.
 */
export function tiledRoof(
  w: number,
  d: number,
  rise: number,
  roof: THREE.Color,
  wall: THREE.Color,
  y: number,
  options: {
    /** Overhang past the gable ends: none on a terrace, where roofs butt */
    sideOverhang?: number;
    /** The grain of the gable ends */
    gable?: Grain;
    /** Tiles' grain: across when the roof is turned to run along z */
    tiles?: Grain;
  } = {},
) {
  const overhang = 0.45;
  const sideOverhang = options.sideOverhang ?? overhang;
  const tiles = options.tiles ?? GRAIN.tiles;
  const parts: THREE.BufferGeometry[] = [];
  const length = w + 2 * sideOverhang;
  const half = d / 2 + overhang;
  // The pitch is set by the walls: the slope passes exactly over the wall
  // tops (y at z = ±d/2) and runs on past them for the overhang
  const angle = Math.atan2(rise, d / 2);
  const slope = half / Math.cos(angle);
  // A few centimetres up: the tile valleys clear the wall tops
  const centreY = y + rise - (Math.tan(angle) * half) / 2 + 0.06;
  const columns = Math.max(8, Math.round(length / 0.32));
  for (const side of [1, -1]) {
    const plane = new THREE.PlaneGeometry(length, slope, columns * 2, 3);
    const positions = plane.getAttribute('position');
    for (let i = 0; i < positions.count; i += 1) {
      const x = positions.getX(i);
      // Round tiles: a bump every column
      const bump =
        Math.abs(Math.sin(((x + length / 2) / length) * columns * Math.PI)) *
        0.07;
      positions.setZ(i, bump);
    }
    plane.computeVertexNormals();
    // Lay it on the slope: tilt, then move so its top edge is the ridge
    plane.rotateX(-Math.PI / 2);
    plane.rotateX(side * angle);
    plane.translate(0, centreY, (side * half) / 2);
    parts.push(paint(plane, roof, tiles));
  }
  // Ridge tiles, flush with the gables on a terrace
  const ridge = new THREE.CylinderGeometry(
    0.22,
    0.22,
    length + (sideOverhang > 0 ? 0.1 : 0),
    10,
    1,
  );
  ridge.rotateZ(Math.PI / 2);
  ridge.translate(0, y + rise + 0.1, 0);
  parts.push(paint(ridge, roof.clone().multiplyScalar(0.82), tiles));
  // Gable ends
  for (const x of [-w / 2, w / 2]) {
    const gableEnd = new THREE.BufferGeometry();
    const sx = x < 0 ? -1 : 1;
    gableEnd.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        sx > 0
          ? [x, y, d / 2, x, y, -d / 2, x, y + rise, 0]
          : [x, y, -d / 2, x, y, d / 2, x, y + rise, 0],
        3,
      ),
    );
    gableEnd.computeVertexNormals();
    parts.push(paint(gableEnd, wall, options.gable ?? GRAIN.plaster));
  }
  // Eaves: a fascia board along each lower edge of the tiles
  const eave = y - Math.tan(angle) * overhang + 0.06;
  for (const side of [1, -1])
    parts.push(
      paint(
        block(length, 0.16, 0.08, 0, eave - 0.14, side * (half - 0.02)),
        wall.clone().multiplyScalar(0.85),
        GRAIN.wood,
      ),
    );
  return merge(parts);
}

/** A window: stone frame, glass, a sill, louvred shutters folded open */
export function windowParts(
  x: number,
  y: number,
  z: number,
  facing: 1 | -1,
  shutter: THREE.Color,
  random: Random,
  tall = false,
) {
  const h = tall ? 2.2 : 1.35;
  const parts = [
    paint(
      block(1.1, h + 0.16, 0.1, x, y - 0.08, z + facing * 0.02),
      STONE,
      GRAIN.stone,
    ),
    paint(block(0.82, h - 0.1, 0.1, x, y, z + facing * 0.05), GLASS),
    // Glazing bars
    // Glazing bars a touch inside the glass's edges: not in their planes
    paint(block(0.05, h - 0.13, 0.12, x, y + 0.015, z + facing * 0.06), STONE),
    paint(block(0.8, 0.05, 0.12, x, y + h * 0.55, z + facing * 0.06), STONE),
    paint(
      // Its back a centimetre off the frame's, both inside the wall
      block(1.2, 0.09, 0.25, x, y - 0.12, z + facing * 0.105),
      STONE_DARK,
      GRAIN.stone,
    ),
  ];
  // Shutters, folded back against the wall, with their louvres
  for (const side of [-1, 1]) {
    const sx = x + side * 0.83;
    parts.push(
      paint(
        block(0.52, h, 0.06, sx, y - 0.04, z + facing * 0.05),
        shutter,
        GRAIN.wood,
      ),
    );
    for (let l = 0; l < (tall ? 9 : 6); l += 1)
      parts.push(
        paint(
          block(
            0.44,
            0.04,
            0.04,
            sx,
            y + 0.12 + l * (h / (tall ? 9.5 : 6.5)),
            z + facing * 0.09,
          ),
          shutter.clone().multiplyScalar(0.78),
        ),
      );
  }
  // A flower box under some windows
  if (!tall && random() < 0.35) {
    parts.push(
      paint(block(0.95, 0.22, 0.24, x, y - 0.38, z + facing * 0.2), TERRACOTTA),
    );
    const blooms = [
      srgb(0xe8406a),
      srgb(0xf05a4a),
      srgb(0xffffff),
      srgb(0xd85bb8),
    ];
    for (let f = 0; f < 4; f += 1) {
      const bloom = lump(0.13, 1, 0.3, random() * 10);
      bloom.translate(x - 0.33 + f * 0.22, y - 0.12, z + facing * 0.2);
      parts.push(
        paint(
          shade(
            bloom,
            srgb(0x3f7a2a),
            blooms[Math.floor(random() * blooms.length)],
            { random },
          ),
          WALLS[0],
        ),
      );
    }
  }
  return parts;
}

/** A front door: stone frame, two panels, a step, a lamp beside it */
function doorParts(
  dx: number,
  front: number,
  shutter: THREE.Color,
  random: Random,
) {
  const doorColour =
    random() < 0.5 ? shutter.clone().multiplyScalar(0.8) : WOOD;
  return [
    paint(block(1.5, 2.55, 0.12, dx, 0, front + 0.02), STONE, GRAIN.stone),
    paint(block(1.15, 2.3, 0.12, dx, 0, front + 0.05), doorColour, GRAIN.wood),
    paint(
      block(0.04, 2.1, 0.14, dx, 0.1, front + 0.07),
      doorColour.clone().multiplyScalar(0.7),
    ),
    paint(
      block(1.7, 0.18, 0.6, dx, -0.05, front + 0.3),
      STONE_DARK,
      GRAIN.stone,
    ),
    paint(block(0.18, 0.28, 0.18, dx + 0.95, 2.4, front + 0.12), IRON),
    paint(
      block(0.12, 0.16, 0.12, dx + 0.95, 2.26, front + 0.12),
      srgb(0xffd98a),
    ),
  ];
}

/** A house: walls, plinth, quoins, a tiled roof, windows, a door, and the charm */
export function house(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const w = 7 + random() * 4;
  const d = 6 + random() * 2.5;
  const floors = random() < 0.25 ? 1 : random() < 0.75 ? 2 : 3;
  const storey = 3.1;
  const h = floors * storey + 0.3;
  const wall = WALLS[Math.floor(random() * WALLS.length)];
  const roof = ROOFS[Math.floor(random() * ROOFS.length)];
  const shutter = SHUTTERS[Math.floor(random() * SHUTTERS.length)];
  const trim = wall.clone().multiplyScalar(0.88);
  // Walls sink a metre: houses sit on slopes without floating
  const parts = [paint(block(w, h + 1, d, 0, -1, 0), wall, GRAIN.plaster)];
  parts.push(
    paint(block(w + 0.14, 0.7, d + 0.14, 0, -0.2, 0), STONE_DARK, GRAIN.stone),
  );
  // A string course between floors, a cornice under the eaves
  for (let f = 1; f < floors; f += 1)
    parts.push(paint(block(w + 0.08, 0.14, d + 0.08, 0, f * storey, 0), trim));
  // The cornice stops under the tiles' valleys
  parts.push(paint(block(w + 0.2, 0.2, d + 0.2, 0, h - 0.52, 0), trim));
  // Quoins: stone blocks up the corners, long and short in turn
  for (const cx of [-w / 2, w / 2])
    for (const cz of [-d / 2, d / 2])
      // Up to the cornice, never into the roof
      for (let q = 0; 0.5 + q * 0.55 + 0.46 <= h - 0.55; q += 1) {
        const long = q % 2 === 0;
        parts.push(
          paint(
            block(
              long ? 0.7 : 0.4,
              0.46,
              long ? 0.4 : 0.7,
              cx - Math.sign(cx) * (long ? 0.33 : 0.18),
              0.5 + q * 0.55,
              cz - Math.sign(cz) * (long ? 0.18 : 0.33),
            ),
            STONE,
            GRAIN.stone,
          ),
        );
      }
  parts.push(tiledRoof(w, d, 1.6 + random() * 0.7, roof, wall, h));

  // Windows on both long faces; the front (+z) gets the door
  const columns = Math.max(2, Math.floor(w / 2.4));
  const doorColumn = Math.floor(columns / 2);
  const balcony = floors >= 2 && random() < 0.5;
  for (const facing of [1, -1] as const)
    for (let f = 0; f < floors; f += 1)
      for (let c = 0; c < columns; c += 1) {
        const x = -w / 2 + ((c + 0.5) * w) / columns;
        const z = (facing * d) / 2;
        const y = f * storey + 0.95;
        if (f === 0 && facing === 1 && c === doorColumn) continue;
        const tall = balcony && facing === 1 && f === 1 && c === doorColumn;
        parts.push(
          ...windowParts(
            x,
            tall ? f * storey + 0.2 : y,
            z,
            facing,
            shutter,
            random,
            tall,
          ),
        );
      }

  // The door: frame, two panels, a step, a lamp over it
  const dx = -w / 2 + ((doorColumn + 0.5) * w) / columns;
  const front = d / 2;
  parts.push(...doorParts(dx, front, shutter, random));

  // A balcony with a wrought-iron rail over the door
  if (balcony) {
    const by = storey;
    parts.push(
      paint(
        block(2.6, 0.16, 0.9, dx, by - 0.1, front + 0.45),
        STONE,
        GRAIN.stone,
      ),
    );
    for (let r = 0; r <= 12; r += 1)
      parts.push(
        paint(
          block(
            0.04,
            0.95,
            0.04,
            dx - 1.25 + r * (2.5 / 12),
            by + 0.06,
            front + 0.86,
          ),
          IRON,
        ),
      );
    parts.push(paint(block(2.6, 0.06, 0.08, dx, by + 1.0, front + 0.86), IRON));
    for (const side of [-1, 1])
      parts.push(
        paint(
          block(0.06, 0.06, 0.85, dx + side * 1.28, by + 1.0, front + 0.45),
          IRON,
        ),
      );
  }

  // A striped awning over a ground-floor window, some houses
  if (random() < 0.3) {
    const ax = -w / 2 + ((columns - 0.5) * w) / columns;
    const stripes = [WALLS[6], shutter];
    for (let s = 0; s < 6; s += 1) {
      const strip = block(
        0.32,
        0.05,
        1.1,
        ax - 0.8 + s * 0.32,
        2.35,
        front + 0.55,
      );
      strip.rotateX(0);
      const tilt = new THREE.Matrix4().makeRotationX(0.32);
      const pivot = new THREE.Vector3(0, 2.4, front);
      strip
        .translate(-pivot.x, -pivot.y, -pivot.z)
        .applyMatrix4(tilt)
        .translate(pivot.x, pivot.y, pivot.z);
      parts.push(paint(strip, stripes[s % 2]));
    }
  }

  // A chimney with its cap
  if (random() < 0.7) {
    const cx = (random() - 0.5) * w * 0.6;
    parts.push(
      paint(
        block(0.75, 2.0, 0.75, cx, h + 0.4, -d * 0.15),
        wall,
        GRAIN.plaster,
      ),
    );
    parts.push(
      paint(block(0.95, 0.12, 0.95, cx, h + 2.4, -d * 0.15), STONE_DARK),
    );
    parts.push(
      paint(block(0.5, 0.25, 0.5, cx, h + 2.52, -d * 0.15), roof, GRAIN.tiles),
    );
  }

  // A potted plant by the door
  if (random() < 0.6) {
    const px = dx + (random() < 0.5 ? -1.2 : 1.2);
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.28, 0.2, 0.5, 10).translate(
          px,
          0.25,
          front + 0.45,
        ),
        TERRACOTTA,
      ),
    );
    const plant = lump(0.45, 1, 0.25, random() * 9);
    plant.scale(1, 1.2, 1).translate(px, 0.95, front + 0.45);
    parts.push(
      paint(shade(plant, srgb(0x2c6324), srgb(0x93c94a), { random }), WALLS[0]),
    );
  }
  return merge(parts);
}

/**
 * The same house seen from afar: its walls, its roof and its colours, a
 * few dozen triangles. Draws the same random numbers as `house` first, so
 * size and colours match.
 */
export function houseFar(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const w = 7 + random() * 4;
  const d = 6 + random() * 2.5;
  const floors = random() < 0.25 ? 1 : random() < 0.75 ? 2 : 3;
  const h = floors * 3.1 + 0.3;
  const wall = WALLS[Math.floor(random() * WALLS.length)];
  const roof = ROOFS[Math.floor(random() * ROOFS.length)];
  const rise = 1.6 + random() * 0.7;
  const slopes = new THREE.BufferGeometry();
  const x0 = -w / 2 - 0.4;
  const x1 = w / 2 + 0.4;
  const z = d / 2 + 0.4;
  const top = h + rise;
  slopes.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        [x0, h, z],
        [x1, h, z],
        [x1, top, 0],
        [x0, h, z],
        [x1, top, 0],
        [x0, top, 0],
        [x1, h, -z],
        [x0, h, -z],
        [x0, top, 0],
        [x1, h, -z],
        [x0, top, 0],
        [x1, top, 0],
        [-w / 2, h, -d / 2],
        [-w / 2, h, d / 2],
        [-w / 2, top, 0],
        [w / 2, h, d / 2],
        [w / 2, h, -d / 2],
        [w / 2, top, 0],
      ].flat(),
      3,
    ),
  );
  slopes.computeVertexNormals();
  const colours = new Float32Array(18 * 3);
  for (let i = 0; i < 18; i += 1) {
    const c = i < 12 ? roof : wall;
    colours.set([c.r, c.g, c.b], i * 3);
  }
  slopes.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return merge([
    paint(block(w, h + 1, d, 0, -1, 0), wall, GRAIN.plaster),
    paint(slopes, roof, GRAIN.tiles),
  ]);
}

/** Ochres and limes of a village street: warmer than the lone houses */
const STREET_WALLS = [
  ...WALLS,
  srgb(0xe8c68e),
  srgb(0xdca57a),
  srgb(0xf0d9a8),
  srgb(0xe6b48f),
];
/** Terraced houses are this deep, front at +ROW_DEPTH / 2 */
export const ROW_DEPTH = 8;
const ROW_STOREY = 3;

/** What a terraced house is made of, drawn in the same order by both builds */
function rowHouseSpec(seed: number, floors: number) {
  const random = rng(seed);
  return {
    random,
    h: floors * ROW_STOREY + 0.3,
    wall: STREET_WALLS[Math.floor(random() * STREET_WALLS.length)],
    roof: ROOFS[Math.floor(random() * ROOFS.length)],
    shutter: SHUTTERS[Math.floor(random() * SHUTTERS.length)],
    rise: 1.4 + random() * 0.6,
  };
}

/** Parts built facing +z at x = along, turned onto a side wall */
function onSide(
  parts: THREE.BufferGeometry[],
  side: 1 | -1,
  w: number,
): THREE.BufferGeometry[] {
  return parts.map((part) =>
    part.rotateY((side * Math.PI) / 2).translate((side * w) / 2, 0, 0),
  );
}

/**
 * A terraced village house: a front of shutters and balconettes, a
 * Provençal génoise under the eaves, a shop or a café on the ground floor
 * for some. Party walls are blank and the roof stops flush with them, so
 * neighbours butt with no gap; a corner house dresses its open side.
 */
export function rowHouse(
  seed: number,
  width: number,
  floors: 2 | 3 | 4,
  corner: 'left' | 'right' | null = null,
): THREE.BufferGeometry {
  const { random, h, wall, roof, shutter, rise } = rowHouseSpec(seed, floors);
  const w = width;
  const d = ROW_DEPTH;
  const front = d / 2;
  const trim = wall.clone().multiplyScalar(0.88);
  const parts = [paint(block(w, h + 1, d, 0, -1, 0), wall, GRAIN.plaster)];
  // Plinth, string courses: exactly the house's width, so terraces line up
  // (a corner house's run on round its open side)
  const open = corner === 'right' ? 1 : corner === 'left' ? -1 : 0;
  // On a party wall each band stops a centimetre short of the edge: flush,
  // its end would sit in the very plane of the wall's and flicker
  const reach = (by: number) => [
    w - 0.02 + Math.abs(open) * (by + 0.01),
    open * (by + 0.01) * 0.5,
  ];
  const [plinthW, plinthX] = reach(0.07);
  parts.push(
    paint(
      block(plinthW, 0.7, d + 0.14, plinthX, -0.2, 0),
      STONE_DARK,
      GRAIN.stone,
    ),
  );
  const [courseW, courseX] = reach(0.065);
  for (let f = 1; f < floors; f += 1)
    parts.push(
      paint(block(courseW, 0.14, d + 0.11, courseX, f * ROW_STOREY, 0), trim),
    );
  // The génoise: two courses of tiles stepping out under the eaves
  for (const side of [1, -1]) {
    parts.push(
      paint(
        block(w - 0.02, 0.12, 0.3, 0, h - 0.42, side * (front + 0.07)),
        TERRACOTTA,
      ),
      paint(
        block(w - 0.02, 0.06, 0.34, 0, h - 0.3, side * (front + 0.09)),
        trim,
      ),
      paint(
        block(w - 0.02, 0.12, 0.42, 0, h - 0.24, side * (front + 0.11)),
        TERRACOTTA.clone().multiplyScalar(1.08),
      ),
    );
  }
  parts.push(tiledRoof(w, d, rise, roof, wall, h, { sideOverhang: 0 }));

  const columns = Math.max(2, Math.floor(w / 2.3));
  const doorColumn = Math.floor(random() * columns);
  const shop = random() < 0.32;
  const balconettes = random() < 0.45;
  for (let f = 0; f < floors; f += 1)
    for (let c = 0; c < columns; c += 1) {
      const x = -w / 2 + ((c + 0.5) * w) / columns;
      if (f === 0 && (shop || c === doorColumn)) continue;
      const tall = balconettes && f >= 1 && f < floors - (floors > 2 ? 1 : 0);
      const y = tall ? f * ROW_STOREY + 0.25 : f * ROW_STOREY + 0.95;
      parts.push(...windowParts(x, y, front, 1, shutter, random, tall));
      if (tall) {
        // A balconette: a stone sill and a wrought-iron rail
        parts.push(
          paint(
            block(1.5, 0.12, 0.42, x, y - 0.18, front + 0.21),
            STONE,
            GRAIN.stone,
          ),
          paint(block(1.5, 0.05, 0.05, x, y + 0.8, front + 0.4), IRON),
        );
        for (let r = 0; r <= 8; r += 1)
          parts.push(
            paint(
              block(
                0.035,
                0.86,
                0.035,
                x - 0.72 + r * 0.18,
                y - 0.06,
                front + 0.4,
              ),
              IRON,
            ),
          );
      }
    }
  // The back: windows upstairs only
  for (let f = 1; f < floors; f += 1)
    for (let c = 0; c < columns; c += 1)
      if ((c + f) % 2 === 0 || columns <= 2)
        parts.push(
          ...windowParts(
            -w / 2 + ((c + 0.5) * w) / columns,
            f * ROW_STOREY + 0.95,
            -front,
            -1,
            shutter,
            random,
          ),
        );

  if (shop) {
    // A painted wooden shopfront: glass, a door, a fascia, an awning
    const cafe = random() < 0.4;
    const paintwork = cafe
      ? srgb(0x7a2a2a)
      : shutter.clone().multiplyScalar(0.75);
    const sw = w - 1.0;
    parts.push(
      paint(block(sw, 2.75, 0.14, 0, 0.1, front + 0.03), paintwork, GRAIN.wood),
      paint(block(sw - 0.4, 2.0, 0.1, 0, 0.45, front + 0.09), GLASS),
      // The door, glazed above, at one end of the window
      paint(
        block(1.0, 2.25, 0.12, sw / 2 - 0.8, 0.1, front + 0.1),
        paintwork.clone().multiplyScalar(0.8),
        GRAIN.wood,
      ),
      paint(block(0.7, 1.1, 0.13, sw / 2 - 0.8, 1.05, front + 0.1), GLASS),
      // Glazing bars
      paint(block(0.06, 2.0, 0.13, -sw / 6, 0.45, front + 0.09), paintwork),
      paint(block(0.06, 2.0, 0.13, sw / 10, 0.45, front + 0.09), paintwork),
      // The fascia and its sign
      paint(block(sw, 0.5, 0.2, 0, 2.3, front + 0.07), paintwork, GRAIN.wood),
      paint(block(sw - 1.0, 0.32, 0.05, 0, 2.39, front + 0.18), srgb(0xf3e6c8)),
      paint(
        block(sw + 0.1, 0.18, 0.62, 0, -0.05, front + 0.3),
        STONE_DARK,
        GRAIN.stone,
      ),
    );
    // A striped awning, tilted down over the pavement
    const stripes = [srgb(0xf7f3ea), cafe ? srgb(0xc23a33) : shutter];
    const count = Math.round((sw - 0.2) / 0.36);
    const tilt = new THREE.Matrix4().makeRotationX(0.38);
    for (let k = 0; k < count; k += 1) {
      const sx = -(sw - 0.2) / 2 + ((k + 0.5) * (sw - 0.2)) / count;
      const strip = block((sw - 0.2) / count, 0.04, 1.35, sx, 0, 0.675);
      strip.applyMatrix4(tilt).translate(0, 2.22, front + 0.17);
      parts.push(paint(strip, stripes[k % 2]));
      // The scalloped valance
      const drop = new THREE.CylinderGeometry(
        (sw - 0.2) / count / 2,
        (sw - 0.2) / count / 2,
        0.03,
        8,
        1,
        false,
        Math.PI / 2,
        Math.PI,
      );
      drop.rotateX(-Math.PI / 2);
      parts.push(
        paint(
          drop.translate(
            sx,
            2.22 - 1.35 * Math.sin(0.38) + 0.03,
            front + 0.17 + 1.35 * Math.cos(0.38),
          ),
          stripes[k % 2],
        ),
      );
    }
  } else {
    const dx = -w / 2 + ((doorColumn + 0.5) * w) / columns;
    parts.push(...doorParts(dx, front, shutter, random));
    // The house number, blue enamel
    parts.push(
      paint(
        block(0.22, 0.16, 0.03, dx - 0.95, 2.1, front + 0.01),
        srgb(0x2f5f9e),
      ),
    );
  }

  // A zinc downpipe at one end of the front
  const pipe = random() < 0.5 ? -1 : 1;
  parts.push(
    paint(
      new THREE.CylinderGeometry(0.06, 0.06, h - 0.3, 6).translate(
        pipe * (w / 2 - 0.08),
        (h - 0.3) / 2,
        front + 0.09,
      ),
      srgb(0x8f969c),
    ),
  );

  // A corner house dresses its open side: quoins, windows
  if (corner) {
    const side = corner === 'right' ? 1 : -1;
    for (const cz of [-d / 2, d / 2])
      for (let q = 0; 0.5 + q * 0.55 + 0.46 <= h - 0.5; q += 1) {
        const long = q % 2 === 0;
        parts.push(
          paint(
            block(
              long ? 0.7 : 0.4,
              0.46,
              long ? 0.4 : 0.7,
              side * (w / 2 - (long ? 0.33 : 0.18)) + side * 0.02,
              0.5 + q * 0.55,
              cz - Math.sign(cz) * (long ? 0.18 : 0.33) + Math.sign(cz) * 0.02,
            ),
            STONE,
            GRAIN.stone,
          ),
        );
      }
    for (let f = 0; f < floors; f += 1)
      for (const along of [-1.6, 1.6])
        if (f > 0 || along < 0)
          parts.push(
            ...onSide(
              windowParts(along, f * ROW_STOREY + 0.95, 0, 1, shutter, random),
              side,
              w,
            ),
          );
  }

  // A chimney behind the ridge
  if (random() < 0.6) {
    const cx = (random() - 0.5) * (w - 1.6);
    parts.push(
      paint(block(0.7, 2.4, 0.7, cx, h, -d * 0.2), wall, GRAIN.plaster),
      paint(block(0.9, 0.12, 0.9, cx, h + 2.4, -d * 0.2), STONE_DARK),
      paint(block(0.48, 0.24, 0.48, cx, h + 2.52, -d * 0.2), roof, GRAIN.tiles),
    );
  }
  return merge(parts);
}

/** The terraced house from afar: walls, roof, gables, the same colours */
export function rowHouseFar(
  seed: number,
  width: number,
  floors: 2 | 3 | 4,
): THREE.BufferGeometry {
  const { h, wall, roof, rise } = rowHouseSpec(seed, floors);
  const w = width;
  const z = ROW_DEPTH / 2 + 0.45;
  // The far slopes run on to the eaves' overhang, as the near roof does
  const drop = (rise / (ROW_DEPTH / 2)) * 0.45;
  const top = h + rise + 0.06;
  const low = h + 0.06 - drop;
  const x0 = -w / 2;
  const x1 = w / 2;
  const slopes = new THREE.BufferGeometry();
  slopes.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        [x0, low, z],
        [x1, low, z],
        [x1, top, 0],
        [x0, low, z],
        [x1, top, 0],
        [x0, top, 0],
        [x1, low, -z],
        [x0, low, -z],
        [x0, top, 0],
        [x1, low, -z],
        [x0, top, 0],
        [x1, top, 0],
        [x0, h, -ROW_DEPTH / 2],
        [x0, h, ROW_DEPTH / 2],
        [x0, top, 0],
        [x1, h, ROW_DEPTH / 2],
        [x1, h, -ROW_DEPTH / 2],
        [x1, top, 0],
      ].flat(),
      3,
    ),
  );
  slopes.computeVertexNormals();
  const colours = new Float32Array(18 * 3);
  for (let i = 0; i < 18; i += 1) {
    const c = i < 12 ? roof : wall;
    colours.set([c.r, c.g, c.b], i * 3);
  }
  slopes.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return merge([
    paint(block(w, h + 1, ROW_DEPTH, 0, -1, 0), wall, GRAIN.plaster),
    paint(slopes, roof, GRAIN.tiles),
  ]);
}

export interface RowVariant {
  name: string;
  width: number;
  floors: 2 | 3 | 4;
  corner: 'left' | 'right' | null;
  seed: number;
}

/** The terraced houses a village street is built from, by name */
export const ROW_VARIANTS: RowVariant[] = Array.from({ length: 20 }, (_, i) => {
  const widths = [5.5, 6.5, 7.5];
  const floors = ([2, 3, 2, 3, 4] as const)[i % 5];
  return {
    name: `Row_${i}`,
    width: widths[i % 3],
    floors,
    corner: i >= 18 ? 'right' : i >= 16 ? 'left' : null,
    seed: 1200 + i,
  };
});

/** A tower of revolution: a lathe on a profile, painted in bands */
function tower(
  profile: [number, number][],
  segments: number,
  band: (y: number) => THREE.Color,
  grain: Grain,
) {
  const lathe = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
  const g = finish(lathe);
  const positions = g.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i += 3) {
    const y =
      (positions.getY(i) + positions.getY(i + 1) + positions.getY(i + 2)) / 3;
    const c = band(y);
    for (let k = 0; k < 3; k += 1) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return paint(g, WALLS[0], grain);
}

/** The lighthouse: a striped tower, its gallery and lantern, the keeper's house */
export function lighthouse(): THREE.BufferGeometry {
  const red = srgb(0xd0443a);
  const white = srgb(0xf7f3ea);
  const parts: THREE.BufferGeometry[] = [];
  const height = 22;
  parts.push(
    tower(
      [
        [0, 0],
        [3.6, 0],
        [3.4, 0.6],
        // A metre at a time, so every band gets its own faces
        ...Array.from({ length: height - 1 }, (_, i): [number, number] => [
          3.1 - ((i + 1) / (height - 2)) * 0.7,
          2 + i,
        ]).slice(0, height - 2),
        [2.4, height],
        [0, height],
      ],
      24,
      (y) => (y > 2 && Math.floor((y - 2) / 4) % 2 === 0 ? red : white),
      GRAIN.plaster,
    ),
  );
  // Gallery, railing, lantern, dome, finial
  parts.push(
    paint(
      new THREE.CylinderGeometry(3.2, 2.9, 0.45, 24).translate(
        0,
        height + 0.2,
        0,
      ),
      STONE,
      GRAIN.stone,
    ),
  );
  for (let p = 0; p < 24; p += 1) {
    const a = (p / 24) * Math.PI * 2;
    parts.push(
      paint(
        block(
          0.06,
          1.0,
          0.06,
          Math.cos(a) * 3.05,
          height + 0.42,
          Math.sin(a) * 3.05,
        ),
        IRON,
      ),
    );
  }
  parts.push(
    paint(
      new THREE.TorusGeometry(3.05, 0.05, 4, 32)
        .rotateX(Math.PI / 2)
        .translate(0, height + 1.42, 0),
      IRON,
    ),
  );
  parts.push(
    paint(
      new THREE.CylinderGeometry(1.7, 1.7, 2.6, 12).translate(
        0,
        height + 1.75,
        0,
      ),
      srgb(0xfff1b8),
    ),
  );
  for (let m = 0; m < 8; m += 1) {
    const a = (m / 8) * Math.PI * 2;
    parts.push(
      paint(
        block(
          0.1,
          2.6,
          0.1,
          Math.cos(a) * 1.72,
          height + 0.45,
          Math.sin(a) * 1.72,
        ),
        IRON,
      ),
    );
  }
  parts.push(
    paint(
      new THREE.SphereGeometry(
        1.95,
        16,
        8,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2,
      ).translate(0, height + 3.05, 0),
      red,
    ),
  );
  parts.push(
    paint(
      new THREE.SphereGeometry(0.3, 10, 6).translate(0, height + 5.1, 0),
      IRON,
    ),
  );
  // Door and windows up the tower
  parts.push(paint(block(1.3, 2.4, 0.4, 0, 0.3, 3.2), STONE, GRAIN.stone));
  parts.push(
    paint(block(0.9, 2.1, 0.42, 0, 0.3, 3.22), srgb(0x2f7397), GRAIN.wood),
  );
  for (let wv = 0; wv < 3; wv += 1) {
    const y = 6 + wv * 5;
    const r = 3.1 - ((y - 2) / (height - 2)) * 0.7;
    parts.push(paint(block(0.6, 0.9, 0.3, 0, y, r), GLASS));
  }
  // The keeper's house beside it
  const keeper = house(4242);
  keeper.translate(8.5, 0, 0);
  parts.push(keeper);
  // A low white wall around the yard
  for (const [x, z, w, d] of [
    [5, 7, 20, 0.5],
    [5, -7, 20, 0.5],
    [15, 0, 0.5, 14],
  ] as const)
    parts.push(paint(block(w, 1.1, d, x, 0, z), white, GRAIN.plaster));
  return merge(parts);
}

/**
 * A hull, lofted: cross-sections from the stern to the bow, round-bilged,
 * the sheer rising to a pointed bow. Painted by height: antifouling below
 * the waterline, the hull colour, a white band at the gunwale.
 */
function hull(
  length: number,
  beam: number,
  depth: number,
  colour: THREE.Color,
  transom: number,
) {
  const stations = 16;
  const ring = 9;
  const positions: number[] = [];
  const colours: number[] = [];
  const point = (s: number, k: number): [number, number, number] => {
    const t = s / stations;
    const x = -length / 2 + t * length;
    // Width: the transom at the stern, widest aft of midships, a point at the bow
    const width =
      beam *
      0.5 *
      (transom +
        (1 - transom) * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.15))) *
      (1 - Math.pow(t, 6));
    const sheer = depth * 0.55 + Math.pow(t, 3) * depth * 0.5 + (1 - t) * 0.05;
    const keel = -depth * 0.45 * (1 - Math.pow(t, 4) * 0.6);
    const a = (k / (ring - 1)) * Math.PI;
    // Round bilge: half an ellipse from gunwale to gunwale through the keel
    const y = keel + (sheer - keel) * (1 - Math.sin(a)) ** 0.8;
    const z = -Math.cos(a) * width;
    return [x, y, z];
  };
  const red = srgb(0xa63a2f);
  const band = srgb(0xf6f2ea);
  for (let s = 0; s < stations; s += 1)
    for (let k = 0; k < ring - 1; k += 1) {
      const a = point(s, k);
      const b = point(s + 1, k);
      const c = point(s + 1, k + 1);
      const d = point(s, k + 1);
      const sheer = (point(s, 0)[1] + point(s + 1, 0)[1]) / 2;
      // One colour a face: crisp bands, as painted
      for (const tri of [
        [a, b, c],
        [a, c, d],
      ]) {
        // Bands follow the planking: by ring, so they run clean along the hull
        void sheer;
        const fromEdge = Math.min(k, ring - 2 - k);
        const col = fromEdge === 0 ? band : fromEdge >= 3 ? red : colour;
        for (const p of tri) {
          positions.push(...p);
          colours.push(col.r, col.g, col.b);
        }
      }
    }
  // The transom: a fan closing the stern from its middle
  let cx = 0;
  let cy = 0;
  for (let k = 0; k < ring; k += 1) cy += point(0, k)[1] / ring;
  cx = -length / 2;
  // Every edge of the stern ring, the top one between the gunwales too
  for (let k = 0; k < ring; k += 1)
    for (const p of [
      [cx, cy, 0] as [number, number, number],
      point(0, (k + 1) % ring),
      point(0, k),
    ]) {
      positions.push(...p);
      colours.push(colour.r, colour.g, colour.b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.computeVertexNormals();
  /** Half the hull's width at a station fraction t and a height y */
  const halfWidth = (t: number, y: number) => {
    const s = Math.min(stations, Math.max(0, t * stations));
    const [, sheer, edge] = point(s, 0);
    const keel = point(s, (ring - 1) / 2)[1];
    const f = Math.min(
      1,
      Math.max(0, (y - keel) / Math.max(1e-3, sheer - keel)),
    );
    const sinA = 1 - Math.pow(f, 1 / 0.8);
    return Math.abs(edge) * Math.sqrt(Math.max(0, 1 - sinA * sinA));
  };
  return { geometry: paint(g, colour, GRAIN.wood), point, halfWidth };
}

/** A ring lifebuoy, red and white quarters, in the xy plane */
function lifebuoy(): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(0.3, 0.075, 8, 24).toNonIndexed();
  const positions = ring.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const red = srgb(0xe2432f);
  const white = srgb(0xf7f3ea);
  for (let i = 0; i < positions.count; i += 3) {
    // One colour a face, from the angle of its middle around the ring
    let x = 0;
    let y = 0;
    for (let k = 0; k < 3; k += 1) {
      x += positions.getX(i + k);
      y += positions.getY(i + k);
    }
    const quarter = Math.floor(
      ((Math.atan2(y, x) + Math.PI * 2.25) / (Math.PI / 2)) % 4,
    );
    const c = quarter % 2 ? white : red;
    for (let k = 0; k < 3; k += 1) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  ring.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return paint(ring, red);
}

/** A boat: a sailing boat, a pointu with its wheelhouse, or a dinghy */
export function boat(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const kind = seed % 3;
  const colour = SHUTTERS[Math.floor(random() * SHUTTERS.length)];
  const length = kind === 2 ? 4 : 7 + random() * 3;
  const beam = kind === 2 ? 1.7 : 2.6;
  const depth = kind === 2 ? 0.9 : 1.4;
  const { geometry, point, halfWidth } = hull(
    length,
    beam,
    depth,
    colour,
    kind === 1 ? 0.3 : 0.65,
  );
  const parts = [geometry];
  const deck = depth * 0.42;
  // The deck: the hull's own outline at deck height, a little inset
  const outline = new THREE.Shape();
  const steps = 24;
  // From just inside the transom: the deck's end must not lie in its plane
  const stern = 0.06 / length;
  for (let i = 0; i <= steps; i += 1) {
    const t = stern + (i / steps) * (1 - stern);
    const x = -length / 2 + t * length;
    const w = Math.max(0.001, halfWidth(t, deck) - 0.05);
    if (i === 0) outline.moveTo(x, -w);
    else outline.lineTo(x, -w);
  }
  for (let i = steps; i >= 0; i -= 1) {
    const t = stern + (i / steps) * (1 - stern);
    outline.lineTo(
      -length / 2 + t * length,
      Math.max(0.001, halfWidth(t, deck) - 0.05),
    );
  }
  const plank = new THREE.ExtrudeGeometry(outline, {
    depth: 0.06,
    bevelEnabled: false,
  });
  plank.rotateX(Math.PI / 2);
  plank.translate(0, deck + 0.06, 0);
  parts.push(paint(plank, srgb(0xd6b98a), GRAIN.wood));
  // A rubbing strake along each gunwale, a smooth wooden tube
  for (const k of [0, 8]) {
    const curve = new THREE.CatmullRomCurve3(
      Array.from({ length: 17 }, (_, st) => {
        const p = point(st, k);
        return new THREE.Vector3(p[0], p[1] - 0.06, p[2]);
      }),
    );
    parts.push(
      paint(
        new THREE.TubeGeometry(curve, 32, 0.07, 6, false),
        WOOD,
        GRAIN.wood,
      ),
    );
  }
  if (kind === 0) {
    // Mast, boom, a mainsail bellied by the wind, a jib
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.07, 0.09, 8.5, 8).translate(
          0.4,
          deck + 4.25,
          0,
        ),
        srgb(0xeee8dc),
      ),
    );
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.05, 0.05, 3.4, 6)
          .rotateZ(Math.PI / 2)
          .translate(-1.3, deck + 1.1, 0),
        srgb(0xeee8dc),
      ),
    );
    const sail = (
      x0: number,
      x1: number,
      y0: number,
      y1: number,
      bulge: number,
    ) => {
      const g = new THREE.PlaneGeometry(1, 1, 6, 6);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i += 1) {
        const u = p.getX(i) + 0.5;
        const v = p.getY(i) + 0.5;
        // A triangle: the plane's columns pinched towards the top
        const x = x0 + (x1 - x0) * u * (1 - v);
        const y = y0 + (y1 - y0) * v;
        p.setXYZ(i, x, y, Math.sin(u * Math.PI) * (1 - v) * bulge);
      }
      g.computeVertexNormals();
      return paint(g, srgb(0xfbf8f0));
    };
    parts.push(sail(-2.9, 0.35, deck + 1.2, deck + 8.2, 0.45));
    parts.push(sail(0.5, length * 0.42, deck + 0.6, deck + 6.8, 0.3));
  } else if (kind === 1) {
    // A pointu: a little wheelhouse with windows, a short mast
    parts.push(
      paint(
        softBlock(1.8, 1.5, 1.5, 0.08, -0.6, deck, 0),
        WALLS[0],
        GRAIN.wood,
      ),
    );
    parts.push(
      paint(softBlock(2.1, 0.12, 1.8, 0.04, -0.6, deck + 1.5, 0), colour),
    );
    for (const side of [-1, 1])
      parts.push(
        paint(block(1.2, 0.5, 0.05, -0.6, deck + 0.8, side * 0.77), GLASS),
      );
    parts.push(paint(block(0.05, 0.5, 1.0, 0.31, deck + 0.8, 0), GLASS));
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.06, 0.07, 3.6, 6).translate(
          0.9,
          deck + 1.8,
          0,
        ),
        srgb(0xeee8dc),
      ),
    );
    // Nets on the foredeck
    const nets = lump(0.55, 1, 0.3, random() * 9);
    nets.scale(1.2, 0.5, 1).translate(1.9, deck + 0.25, 0);
    parts.push(
      paint(shade(nets, srgb(0x2f5d7a), srgb(0x5f9fc0), { random }), WALLS[0]),
    );
    // A lifebuoy hung on the back of the wheelhouse, clear of the hull
    parts.push(
      lifebuoy()
        .rotateY(Math.PI / 2)
        .translate(-1.58, deck + 0.95, 0),
    );
  } else {
    // A dinghy: two thwarts and a pair of oars
    for (const x of [-0.6, 0.7])
      parts.push(
        paint(
          block(
            0.3,
            0.06,
            2 * halfWidth((x + length / 2) / length, deck + 0.15) - 0.06,
            x,
            deck + 0.15,
            0,
          ),
          WOOD,
          GRAIN.wood,
        ),
      );
    for (const side of [-1, 1]) {
      const oar = new THREE.CylinderGeometry(0.04, 0.04, 2.8, 6)
        .rotateZ(Math.PI / 2)
        .rotateY(side * 0.15);
      oar.translate(0, deck + 0.3, side * 0.45);
      parts.push(paint(oar, WOOD, GRAIN.wood));
    }
  }
  return merge(parts);
}

/** A stretch of quay: dressed stone blocks, a paved top, bollards, crates */
export function quay(length: number): THREE.BufferGeometry {
  const random = rng(17);
  const width = 12;
  const parts = [
    paint(block(width, 4.2, length, 0, -3, 0), STONE, GRAIN.stone),
  ];
  parts.push(
    paint(
      block(width + 0.4, 0.3, length + 0.4, 0, 1.0, 0),
      STONE_DARK,
      GRAIN.stone,
    ),
  );
  for (let z = -length / 2 + 4; z < length / 2; z += 9)
    for (const side of [-1, 1]) {
      const x = side * (width / 2 - 0.6);
      parts.push(
        paint(
          new THREE.CylinderGeometry(0.28, 0.34, 0.7, 10).translate(x, 1.65, z),
          IRON,
        ),
      );
      parts.push(
        paint(
          new THREE.SphereGeometry(
            0.34,
            10,
            5,
            0,
            Math.PI * 2,
            0,
            Math.PI / 2,
          ).translate(x, 2.0, z),
          IRON,
        ),
      );
    }
  for (let c = 0; c < 6; c += 1) {
    const z = -length / 2 + 6 + random() * (length - 12);
    const x = (random() - 0.5) * (width - 4);
    parts.push(
      paint(block(0.9, 0.7, 0.9, x, 1.3, z, random()), WOOD, GRAIN.wood),
    );
    if (random() < 0.5)
      parts.push(
        paint(
          block(0.8, 0.6, 0.8, x + 0.1, 2.0, z, random()),
          WOOD.clone().multiplyScalar(0.85),
          GRAIN.wood,
        ),
      );
  }
  // Lamp posts along the middle
  for (let z = -length / 2 + 10; z < length / 2; z += 30) {
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.08, 0.12, 4, 8).translate(0, 3.15, z),
        IRON,
      ),
    );
    parts.push(paint(block(0.5, 0.6, 0.5, 0, 5.1, z), srgb(0xffe6a8)));
    parts.push(
      paint(
        new THREE.ConeGeometry(0.45, 0.35, 4)
          .rotateY(Math.PI / 4)
          .translate(0, 5.85, z),
        IRON,
      ),
    );
  }
  return merge(parts);
}

/** A kilometre stone: the French borne, white with a rounded red cap */
export function kmStone(): THREE.BufferGeometry {
  const white = srgb(0xf4f1e8);
  const red = srgb(0xcc3b31);
  // The rounded top: a half disc, extruded through the stone's depth
  const arc = new THREE.Shape();
  arc.absarc(0, 0, 0.25, 0, Math.PI, false);
  const cap = new THREE.ExtrudeGeometry(arc, {
    depth: 0.31,
    bevelEnabled: false,
    curveSegments: 12,
  });
  cap.translate(0, 0.6, -0.155);
  return merge([
    paint(softBlock(0.48, 0.6, 0.3, 0.03, 0, 0, 0), white, GRAIN.stone),
    paint(cap, red),
    paint(block(0.5, 0.1, 0.31, 0, 0.5, 0), red),
    paint(block(0.62, 0.1, 0.42, 0, -0.05, 0), STONE_DARK, GRAIN.stone),
  ]);
}

/** A canvas painted by `draw`, as a texture */
export function canvasTexture(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * A race arch as the big events inflate them: one fat tube rising from each
 * foot and curving over the road in a single span, its chambers sewn in
 * bands (the logo's four colours spiralling round the night blue), every
 * seam a soft pinch. Weighted feet, the blowers humming beside them, guy
 * ropes pegged into the verges, a chequered line painted across the road.
 * No words: the colours say whose race it is.
 */
export function inflatableArch(span: number): THREE.Object3D {
  const group = new THREE.Group();
  const night = srgb(0x13205f);
  const white = srgb(0xf7f4ec);
  const echo = [0x6ec1fc, 0xd078f7, 0xff8c5c, 0x4cffa9].map(srgb);
  const radius = 0.78;
  const half = span / 2 + radius + 0.35;
  const rise = 6.4;
  // The tube's axis: straight up from each foot, then a flattened arch
  const axis: THREE.Vector3[] = [];
  const legs = rise * 0.45;
  for (let i = 0; i <= 6; i += 1)
    axis.push(new THREE.Vector3(-half, 0.5 + (i / 6) * legs, 0));
  for (let i = 1; i < 30; i += 1) {
    const a = Math.PI - (i / 30) * Math.PI;
    axis.push(
      new THREE.Vector3(
        Math.cos(a) * half,
        0.5 + legs + Math.sin(a) * (rise - legs - 0.5),
        0,
      ),
    );
  }
  for (let i = 6; i >= 0; i -= 1)
    axis.push(new THREE.Vector3(half, 0.5 + (i / 6) * legs, 0));
  const curve = new THREE.CatmullRomCurve3(axis, false, 'centripetal');
  const along = 300;
  const around = 36;
  const frames = curve.computeFrenetFrames(along, false);
  const length = curve.getLength();
  const positions: number[] = [];
  const colours: number[] = [];
  const chamber = 0.95;
  const ring = (i: number) => {
    const t = i / along;
    const p = curve.getPointAt(t);
    const s = t * length;
    // A pinch at every seam between chambers, the chambers plump between
    const seam = Math.abs(Math.sin((s / chamber) * Math.PI));
    const r = radius * (0.9 + 0.1 * Math.pow(seam, 0.45));
    return Array.from({ length: around + 1 }, (_, k) => {
      const a = (k / around) * Math.PI * 2;
      const n = frames.normals[i]
        .clone()
        .multiplyScalar(Math.cos(a))
        .add(frames.binormals[i].clone().multiplyScalar(Math.sin(a)));
      // The logo's echo: its four colours in stripes side by side, running
      // the whole length of the arch on both of its faces
      const facing = Math.abs(Math.asin(Math.max(-1, Math.min(1, n.z))));
      const stripe = Math.floor((facing - 0.3) / 0.19);
      const c = stripe >= 0 && stripe < 4 ? echo[stripe] : night;
      // A white seam between chambers, a hand wide
      const piping = seam < 0.07 ? white : c;
      return { v: p.clone().addScaledVector(n, r), c: piping };
    });
  };
  const rings = Array.from({ length: along + 1 }, (_, i) => ring(i));
  for (let i = 0; i < along; i += 1)
    for (let k = 0; k < around; k += 1) {
      const quad = [
        rings[i][k],
        rings[i + 1][k],
        rings[i + 1][k + 1],
        rings[i][k + 1],
      ];
      for (const j of [0, 1, 2, 0, 2, 3]) {
        positions.push(quad[j].v.x, quad[j].v.y, quad[j].v.z);
        // One colour a face: crisp bands
        const c = quad[0].c;
        colours.push(c.r, c.g, c.b);
      }
    }
  const tube = new THREE.BufferGeometry();
  tube.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  tube.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  tube.computeVertexNormals();
  const parts: THREE.BufferGeometry[] = [paint(tube, night)];
  for (const side of [-1, 1]) {
    const x = side * half;
    // The weighted foot: a squat drum the tube rises out of
    parts.push(
      paint(
        new THREE.CylinderGeometry(
          radius + 0.32,
          radius + 0.42,
          0.6,
          24,
        ).translate(x, 0.3, 0),
        night,
      ),
      paint(
        new THREE.TorusGeometry(radius + 0.36, 0.08, 8, 28)
          .rotateX(Math.PI / 2)
          .translate(x, 0.6, 0),
        white,
      ),
    );
    // Sandbags round it
    for (let b = 0; b < 4; b += 1) {
      const a = (b / 4) * Math.PI * 2 + Math.PI / 4;
      parts.push(
        paint(
          softBlock(0.7, 0.28, 0.42, 0.1, 0, 0, 0)
            .rotateY(-a)
            .translate(x + Math.cos(a) * 1.45, 0, Math.sin(a) * 1.45),
          srgb(0x6b6250),
        ),
      );
    }
    // The blower: a small drum on the outside, its hose into the foot
    const bx = x + side * 1.9;
    parts.push(
      paint(
        new THREE.CylinderGeometry(0.32, 0.32, 0.5, 16)
          .rotateZ(Math.PI / 2)
          .translate(bx, 0.42, 0.6),
        srgb(0xd8d4c8),
      ),
      paint(
        new THREE.CylinderGeometry(0.34, 0.34, 0.06, 16)
          .rotateZ(Math.PI / 2)
          .translate(bx + side * 0.27, 0.42, 0.6),
        srgb(0x2a2c33),
      ),
      paint(
        new THREE.TubeGeometry(
          new THREE.QuadraticBezierCurve3(
            new THREE.Vector3(bx - side * 0.25, 0.42, 0.6),
            new THREE.Vector3(bx - side * 0.7, 0.1, 0.7),
            new THREE.Vector3(x + side * (radius + 0.3), 0.3, 0.45),
          ),
          12,
          0.09,
          8,
        ),
        srgb(0x2a2c33),
      ),
    );
    // Guy ropes from the shoulder down to pegs, front and back
    const shoulder = curve.getPointAt(side < 0 ? 0.22 : 0.78);
    for (const z of [-1, 1]) {
      const peg = new THREE.Vector3(x + side * 2.6, 0, z * 2.6);
      const sag = shoulder
        .clone()
        .lerp(peg, 0.5)
        .add(new THREE.Vector3(0, -0.25, 0));
      parts.push(
        paint(
          new THREE.TubeGeometry(
            new THREE.QuadraticBezierCurve3(
              shoulder.clone().add(new THREE.Vector3(0, 0, z * radius * 0.9)),
              sag,
              peg,
            ),
            16,
            0.015,
            4,
          ),
          white,
        ),
        paint(
          new THREE.CylinderGeometry(0.04, 0.02, 0.35, 6).translate(
            peg.x,
            0.12,
            peg.z,
          ),
          srgb(0xd04a3a),
        ),
      );
    }
  }
  const mesh = new THREE.Mesh(merge(parts), structureMaterial());
  group.add(mesh);
  // The line across the road: a chequered band, two rows of squares
  const line = new THREE.Group();
  const squares = Math.round(span / 0.5);
  const black = srgb(0x15151a);
  const tiles: THREE.BufferGeometry[] = [];
  for (let k = 0; k < squares; k += 1)
    for (let r = 0; r < 2; r += 1)
      tiles.push(
        paint(
          block(
            span / squares,
            0.02,
            0.5,
            -span / 2 + (k + 0.5) * (span / squares),
            0.08,
            (r - 0.5) * 0.5,
          ),
          (k + r) % 2 ? black : white,
        ),
      );
  line.add(new THREE.Mesh(merge(tiles), structureMaterial()));
  group.add(line);
  return group;
}

/** A col's sign: the brown board of the French mountains, on two round posts */
export function colSign(name: string, height: number): THREE.Object3D {
  const group = new THREE.Group();
  const texture = canvasTexture(640, 320, (context) => {
    context.fillStyle = '#6b3f22';
    context.fillRect(0, 0, 640, 320);
    context.strokeStyle = '#f4ead8';
    context.lineWidth = 12;
    context.strokeRect(18, 18, 604, 284);
    // A little mountain over the name
    context.fillStyle = '#f4ead8';
    context.beginPath();
    context.moveTo(250, 105);
    context.lineTo(300, 50);
    context.lineTo(330, 82);
    context.lineTo(350, 62);
    context.lineTo(395, 105);
    context.closePath();
    context.fill();
    context.textAlign = 'center';
    context.font = '700 70px system-ui, sans-serif';
    context.fillText(name, 320, 190);
    context.font = '600 52px system-ui, sans-serif';
    context.fillText(`${height} m`, 320, 262);
  });
  const board = new THREE.Mesh(
    paint(softBlock(3.2, 1.6, 0.12, 0.05), srgb(0x6b3f22), GRAIN.wood),
    structureMaterial(),
  );
  board.position.y = 2.0;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 1.55),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.75 }),
  );
  face.position.set(0, 2.8, 0.065);
  const posts = new THREE.Mesh(
    merge([
      paint(
        new THREE.CylinderGeometry(0.08, 0.1, 3.3, 10).translate(
          -1.15,
          1.65,
          -0.12,
        ),
        srgb(0x5a3a24),
        GRAIN.wood,
      ),
      paint(
        new THREE.CylinderGeometry(0.08, 0.1, 3.3, 10).translate(
          1.15,
          1.65,
          -0.12,
        ),
        srgb(0x5a3a24),
        GRAIN.wood,
      ),
    ]),
    structureMaterial(),
  );
  group.add(board, face, posts);
  return group;
}

/**
 * The material of every building: lit like the rest of the island, with
 * its surfaces drawn in the shader from the `grain` attribute, and a soft
 * rim on the silhouettes as on the plants.
 */
export function structureMaterial() {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0,
    // Gable ends, sails and banners are single faces
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader);
    shader.uniforms.uTime = islandUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float grain;\nvarying float vGrain;\nvarying vec3 vLocal;\nvarying vec3 vLocalNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGrain = grain;\nvLocal = position;\nvLocalNormal = normal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vGrain;
varying vec3 vLocal;
varying vec3 vLocalNormal;
float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bHash(i), bHash(i + vec2(1, 0)), f.x), mix(bHash(i + vec2(0, 1)), bHash(i + vec2(1, 1)), f.x), f.y);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 n = abs(normalize(vLocalNormal));
  // Coordinates on the face: across it and up it
  vec2 uv = n.x > n.z ? vLocal.zy : vLocal.xy;
  if (n.y > 0.7) uv = vLocal.xz;
  float g = vGrain;
  if (g > 0.5 && g < 1.5) {
    // Lime plaster: soft mottling, darker towards the ground
    float m = bNoise(uv * 1.3) * 0.6 + bNoise(uv * 5.0) * 0.4;
    diffuseColor.rgb *= 0.9 + 0.12 * m;
    diffuseColor.rgb *= 0.86 + 0.14 * smoothstep(-0.5, 1.5, vLocal.y);
  } else if (g > 1.5 && g < 2.5) {
    // Stone: courses of blocks, each its own shade, mortar between
    vec2 b = uv / vec2(0.62, 0.32);
    b.x += step(1.0, mod(floor(b.y), 2.0)) * 0.5;
    vec2 cell = floor(b);
    vec2 f = fract(b);
    float mortar = smoothstep(0.0, 0.06, f.x) * smoothstep(1.0, 0.94, f.x) * smoothstep(0.0, 0.1, f.y) * smoothstep(1.0, 0.9, f.y);
    diffuseColor.rgb *= (0.86 + 0.18 * bHash(cell)) * mix(0.72, 1.0, mortar);
  } else if ((g > 2.5 && g < 3.5) || g > 4.5) {
    // Tiles: rows down the slope, each tile a little different
    // Along the slope, from the ridge down: the same on both sides
    vec2 roofPlan = g > 4.5 ? vLocal.zx : vLocal.xz;
    float row = abs(roofPlan.y) * 3.6 + vLocal.y * 0.4;
    float edge = smoothstep(0.0, 0.12, fract(row));
    vec2 cell = floor(vec2(roofPlan.x * 3.1, row));
    diffuseColor.rgb *= (0.84 + 0.22 * bHash(cell)) * mix(0.7, 1.0, edge);
  } else if (g > 3.5) {
    // Wood: planks with a little grain
    float plank = fract(uv.y * 5.5);
    diffuseColor.rgb *= (0.88 + 0.12 * bNoise(vec2(uv.x * 1.5, floor(uv.y * 5.5) * 7.0))) * mix(0.8, 1.0, smoothstep(0.0, 0.08, plank));
  }
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * (0.06 + rim * 0.3);
}`,
      );
  };
  return material;
}
