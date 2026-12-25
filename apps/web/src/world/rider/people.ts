import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

import type { Detail } from './detail';
import type { HairStyle, RiderSpec } from './spec';

/**
 * The people the riders are: two bodies in their kit and six heads,
 * modelled, dressed (the kit drawn taut over the rider bent over the bars)
 * and baked ahead of time in Blender (see people/README.md), then read
 * here from `./people`. Everything is in metres, for a 1.78 m rider, in the
 * riders' axes (x forward, y up).
 *
 * A body is one set of vertices with an index per garment and per level of
 * detail. Each vertex knows two places: `position`, on the bike with the
 * hands on the hoods, and `apose`, standing with the arms away from the
 * body, which is also what the kit's shader paints from.
 */

export type Sex = 'm' | 'f';
type Level = Exclude<Detail, 'full'>;
export type Point = [number, number, number];

/** Each face's body: 2 and 5 are women */
export const sexOf = (face: number): Sex =>
  face === 2 || face === 5 ? 'f' : 'm';

interface Block {
  at: number;
  size: number;
  count: number;
  stride: number;
  scale?: number;
}

interface Header<Meta> {
  attributes: Record<string, Block>;
  index: Record<string, Omit<Block, 'stride' | 'scale'>>;
  meta: Meta;
}

export interface HandMeta {
  /** Along the hand, towards the thumb, out of its back: riding */
  dir: Point;
  thumb: Point;
  back: Point;
  /** From the wrist to the middle of what is held: the hood, the bar */
  hood: Point;
  bar: Point;
  /** Along the bar held, towards the thumb */
  line: Point;
}

/** How a figure stands by the road (see anatomy's standing) */
export type Standing = 'watch' | 'cheer' | 'clap' | 'wave' | 'flag';

/** The ways the arms are modelled on foot; raised, the left hand is a fist */
export type Arms = 'up' | 'clap' | 'down';

/** Each stand's arms, left and right */
export const ARMS: Record<Standing, readonly [Arms, Arms]> = {
  watch: ['down', 'down'],
  cheer: ['up', 'up'],
  clap: ['clap', 'clap'],
  wave: ['down', 'up'],
  flag: ['up', 'down'],
};

export interface BodyMeta {
  bones: string[];
  /** Riding, in the A pose, and on foot with the arms each way */
  joints: Record<string, Record<'bind' | 'stand' | Arms, Point>>;
  /** From the left wrist to the middle of what its raised fist holds */
  fist: Point;
  balls: Record<'L' | 'R', { bind: Point; stand: Point }>;
  hands: Record<'L' | 'R', HandMeta>;
  /** Each bone's turn from standing to riding, by rows, in Blender's axes */
  rot: Record<string, [Point, Point, Point]>;
}

export interface HeadMeta {
  /** Each eye's centre from the head's joint, and its radius */
  eyes: [number, number, number, number][];
  /** The joint under the skull, standing and riding */
  joint: Point;
  ride: Point;
  /** The skull's turn from standing to riding, by rows */
  turn: [Point, Point, Point];
}

/** A file of the people's, its meshes unpacked as they are asked for */
class Pack<Meta> {
  private readonly header: Header<Meta>;
  private readonly start: number;
  private readonly made = new Map<string, THREE.BufferAttribute>();

  constructor(private readonly bytes: ArrayBuffer) {
    const length = new DataView(bytes).getUint32(0, true);
    this.header = JSON.parse(
      new TextDecoder().decode(new Uint8Array(bytes, 4, length)),
    ) as Header<Meta>;
    this.start = 4 + length;
  }

  get meta() {
    return this.header.meta;
  }

  private decode({ at, size, count }: Block, stride: number) {
    const out = new Uint8Array(count * stride);
    const source = new Uint8Array(this.bytes, this.start + at, size);
    return { out, source, count };
  }

  private once(key: string, make: () => THREE.BufferAttribute) {
    let attribute = this.made.get(key);
    if (!attribute) this.made.set(key, (attribute = make()));
    return attribute;
  }

  private raw(name: string) {
    const block = this.header.attributes[name];
    const { out, source, count } = this.decode(block, block.stride);
    MeshoptDecoder.decodeVertexBuffer(out, count, block.stride, source);
    return { out, count, scale: block.scale ?? 1 };
  }

  /** Places, m; `w` carries the garment's number for a body */
  points(name: string, size: 3 | 4 = 3) {
    return this.once(name, () => {
      const { out, count, scale } = this.raw(name);
      const from = new Int16Array(out.buffer);
      const to = new Float32Array(count * size);
      for (let v = 0; v < count; v += 1) {
        for (let k = 0; k < 3; k += 1)
          to[v * size + k] = (from[v * 4 + k] / 32767) * scale;
        if (size === 4) to[v * size + 3] = from[v * 4 + 3];
      }
      return new THREE.BufferAttribute(to, size);
    });
  }

  /** Directions, a signed byte each, the fourth unused */
  directions(name: string) {
    return this.once(
      name,
      () =>
        new THREE.BufferAttribute(
          new Int8Array(this.raw(name).out.buffer),
          4,
          true,
        ),
    );
  }

  /**
   * The A pose with the arms held another way, left and right: kept in the
   * file as what they move from it, wrapping round. The two sides meet
   * over the breastbone, which hardly moves
   */
  onFoot([left, right]: readonly [Arms, Arms]) {
    const places = this.raw('a');
    const from = new Int16Array(places.out.buffer);
    const own = new Int8Array(this.raw('an').out.buffer);
    const [ways, turns] = ['', 'n'].map((suffix) =>
      [left, right].map((arms) => this.raw(arms + suffix).out.buffer),
    );
    const moves = ways.map((buffer) => new Int16Array(buffer));
    const bends = turns.map((buffer) => new Int8Array(buffer));
    const position = new Float32Array(places.count * 3);
    const normal = new Int8Array(places.count * 4);
    const wrap8 = (x: number) => (x << 24) >> 24;
    const wrap16 = (x: number) => (x << 16) >> 16;
    for (let v = 0; v < places.count; v += 1) {
      const z = (from[v * 4 + 2] / 32767) * places.scale;
      const t = Math.min(1, Math.max(0, z / 0.06 + 0.5));
      for (let k = 0; k < 3; k += 1) {
        const i = v * 4 + k;
        const [l, r] = moves.map((move) => wrap16(from[i] + move[i]));
        position[v * 3 + k] = ((r + (l - r) * t) / 32767) * places.scale;
        const [m, n] = bends.map((bend) => wrap8(own[i] + bend[i]));
        normal[i] = Math.round(n + (m - n) * t);
      }
    }
    return {
      position: new THREE.BufferAttribute(position, 3),
      normal: new THREE.BufferAttribute(normal, 4, true),
    };
  }

  uvs(name: string) {
    return this.once(
      name,
      () =>
        new THREE.BufferAttribute(
          new Uint16Array(this.raw(name).out.buffer),
          2,
          true,
        ),
    );
  }

  bytes4(name: string, normalized: boolean) {
    return this.once(
      name,
      () => new THREE.BufferAttribute(this.raw(name).out, 4, normalized),
    );
  }

  index(name: string) {
    const block = this.header.index[name];
    const out = new Uint8Array(block.count * 4);
    MeshoptDecoder.decodeIndexBuffer(
      out,
      block.count,
      4,
      new Uint8Array(this.bytes, this.start + block.at, block.size),
    );
    return new Uint32Array(out.buffer);
  }
}

const FILES = import.meta.glob<string>('./people/*.{bin,webp}', {
  query: '?url',
  import: 'default',
  eager: true,
});
const urlOf = (file: string) => FILES[`./people/${file}`];

/** Reads a file: a test reads it from the disk instead */
export const reader = {
  read: async (url: string): Promise<ArrayBuffer> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.arrayBuffer();
  },
};

const packs = new Map<string, Pack<unknown>>();
const reading = new Map<string, Promise<void>>();

function read(file: string): Promise<void> {
  let job = reading.get(file);
  if (!job) {
    job = MeshoptDecoder.ready
      .then(() => reader.read(urlOf(file)))
      .then((bytes) => {
        packs.set(file, new Pack(bytes));
      })
      .catch((error: unknown) => {
        // Asked again, it is read again
        reading.delete(file);
        throw error;
      });
    reading.set(file, job);
  }
  return job;
}

function pack<Meta>(file: string) {
  const found = packs.get(file);
  if (!found) throw new Error(`${file} is not read yet: see preparePeople`);
  return found as Pack<Meta>;
}

/** The bodies and the heads read: a rider can then be built at once */
export const preparePeople = () =>
  Promise.all([
    ...(['m', 'f'] as const).map((sex) => read(`body-${sex}.bin`)),
    ...[0, 1, 2, 3, 4, 5].map((face) => read(`head-${face}.bin`)),
  ]).then(() => undefined);

const levelOf = (detail: Detail): Level =>
  detail === 'full' ? 'high' : detail;

const geometries = new Map<string, THREE.BufferGeometry>();
function kept(key: string, make: () => THREE.BufferGeometry) {
  let geometry = geometries.get(key);
  if (!geometry) geometries.set(key, (geometry = make()));
  return geometry;
}

/** Riding or on foot: which of a vertex's places it is drawn from */
export type Bind = 'bind' | Standing;

export const bodyMeta = (sex: Sex) => pack<BodyMeta>(`body-${sex}.bin`).meta;

/** A dressed body, with gloves or bare hands */
export function bodyGeometry(
  sex: Sex,
  gloved: boolean,
  detail: Detail,
  bind: Bind,
) {
  const level = levelOf(detail);
  return kept(`body|${sex}|${gloved}|${level}|${bind}`, () => {
    const body = pack<BodyMeta>(`body-${sex}.bin`);
    const parts = [
      'jersey',
      'shorts',
      'legs',
      'socks',
      ...(gloved ? ['bare', 'glove'] : ['arms']),
    ].map((part) => body.index(`${part}.${level}`));
    const index = new Uint32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of parts) {
      index.set(part, at);
      at += part.length;
    }
    const g = new THREE.BufferGeometry();
    const riding = bind === 'bind';
    const garment = body.points('p', 4);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const { position, normal } =
      bind === 'bind'
        ? { position: garment, normal: body.directions('n') }
        : body.onFoot(ARMS[bind]);
    g.setAttribute('position', position);
    g.setAttribute('normal', normal);
    g.setAttribute('garment', garment);
    g.setAttribute('apose', body.points('a'));
    g.setAttribute('uv', body.uvs('uv'));
    // (Standing, the hands hold nothing)
    if (riding) {
      g.setAttribute('onBar', body.points('b'));
      g.setAttribute('onBarNormal', body.directions('bn'));
    }
    g.setAttribute('skinIndex', body.bytes4('si', false));
    g.setAttribute('skinWeight', body.bytes4('sw', true));
    return g;
  });
}

export const headMeta = (face: number) =>
  pack<HeadMeta>(`head-${face}.bin`).meta;

export function headGeometry(face: number, detail: Detail, bind: Bind) {
  const level = levelOf(detail);
  return kept(`head|${face}|${level}|${bind}`, () => {
    const head = pack<HeadMeta>(`head-${face}.bin`);
    const riding = bind === 'bind';
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(head.index(`head.${level}`), 1));
    g.setAttribute('position', head.points(riding ? 'head.p' : 'head.a'));
    g.setAttribute('normal', head.directions(riding ? 'head.n' : 'head.an'));
    g.setAttribute('uv', head.uvs('head.uv'));
    g.setAttribute('skinIndex', head.bytes4('head.si', false));
    g.setAttribute('skinWeight', head.bytes4('head.sw', true));
    return g;
  });
}

/** The brows and the lashes, in the head's own frame */
export function fringeGeometry(face: number, detail: Detail) {
  const level = levelOf(detail);
  return kept(`fringe|${face}|${level}`, () => {
    const head = pack<HeadMeta>(`head-${face}.bin`);
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(head.index(`fringe.${level}`), 1));
    g.setAttribute('position', head.points('fringe.p'));
    g.setAttribute('normal', head.directions('fringe.n'));
    g.setAttribute('uv', head.uvs('fringe.uv'));
    return g;
  });
}

/** The hair that is modelled; the shaved heads are painted (see growth) */
export type HairModel =
  | 'beard'
  | 'moustache'
  | 'short'
  | 'messy'
  | 'curly'
  | 'long'
  | 'ponytail'
  | 'bun'
  | 'low';

/**
 * The hair for a style. Under a helmet long hair is tied at the nape, and of
 * short hair only the cropped sides show, which are painted on the skin
 */
export function hairModel(
  style: HairStyle,
  helmeted: boolean,
): HairModel | null {
  if (style === 'bald' || style === 'buzz') return null;
  if (helmeted && (style === 'short' || style === 'messy')) return null;
  if (helmeted && (style === 'ponytail' || style === 'bun' || style === 'long'))
    return 'low';
  return style;
}

/** All the hair a rider's head needs read: the style's, the beard's */
export const hairModels = (
  spec: Pick<RiderSpec, 'hair' | 'facialHair' | 'helmet'>,
): HairModel[] => {
  const style = hairModel(spec.hair.style, spec.helmet.style !== 'none');
  const { facialHair } = spec;
  return [
    ...(style ? [style] : []),
    ...(facialHair === 'beard' || facialHair === 'moustache'
      ? [facialHair]
      : []),
  ];
};

const hairFile = (model: HairModel, face: number) =>
  `hair-${model}-${face}.bin`;
export const hairReady = (model: HairModel, face: number) =>
  read(hairFile(model, face));
export const hasHair = (model: HairModel, face: number) =>
  packs.has(hairFile(model, face));

/**
 * The hair in the head's own frame. Under a helmet only what comes out of
 * it is kept: below the line from the forehead to the nape
 */
export function hairGeometry(
  model: HairModel,
  face: number,
  detail: Detail,
  bind: Bind,
  helmeted: boolean,
) {
  const level = levelOf(detail);
  return kept(`hair|${model}|${face}|${level}|${bind}|${helmeted}`, () => {
    const hair = pack<undefined>(hairFile(model, face));
    const position = hair.points(bind === 'bind' ? 'p' : 'a');
    const whole = hair.index(level);
    let index = whole;
    if (helmeted && model !== 'beard' && model !== 'moustache') {
      const list: number[] = [];
      const over = (v: number) =>
        position.getY(v) - 0.052 - 0.32 * position.getX(v);
      const under = (v: number) =>
        over(v) < 0 &&
        // (Curls are held off the temples by the straps)
        (model !== 'curly' || position.getX(v) < -0.01);
      for (let t = 0; t < whole.length; t += 3) {
        const corners = [whole[t], whole[t + 1], whole[t + 2]];
        // Long hair and curls go behind the ears: cut at the rim, a lock in
        // front of them would hang from nothing
        const loose =
          (model === 'low' || model === 'curly') &&
          corners.some(
            (v) =>
              position.getX(v) > -0.004 ||
              // (or through the ear itself, or be left alone under it)
              (position.getX(v) > -0.032 &&
                Math.abs(position.getZ(v)) > 0.076) ||
              (position.getX(v) > -0.048 && position.getY(v) < 0.05),
          );
        if (!loose && corners.some(under)) list.push(...corners);
      }
      index = Uint32Array.from(list);
      // Pressed to the head as it nears the rim, so its cut ends are under
      // the helmet's edge, or the cap's, which sits closer
      for (const v of new Set(list)) {
        const t = Math.min(1, Math.max(0, 1 + over(v) / 0.034));
        const x = position.getX(v);
        const z = position.getZ(v);
        // (most at the nape, where the cap is gathered in)
        const depth = 0.018 + 0.0105 * Math.min(1, Math.max(0, -x / 0.07));
        const press = (depth * t * t * (3 - 2 * t)) / Math.hypot(x, z);
        position.setX(v, x * (1 - press));
        position.setZ(v, z * (1 - press));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setAttribute('position', position);
    g.setAttribute('normal', hair.directions('n'));
    g.setAttribute('uv', hair.uvs('uv'));
    return g;
  });
}

/** The skull over the ears: what a helmet is centred on, in its frame */
export function skullCentre(face: number) {
  const head = pack<HeadMeta>(`head-${face}.bin`);
  const position = head.points('head.a');
  const [jx, jy] = head.meta.joint;
  let [back, front, top] = [Infinity, -Infinity, -Infinity];
  for (let v = 0; v < position.count; v += 1) {
    const y = position.getY(v) - jy;
    if (y < 0.06) continue;
    top = Math.max(top, y);
    back = Math.min(back, position.getX(v) - jx);
    front = Math.max(front, position.getX(v) - jx);
  }
  return new THREE.Vector3((back + front) / 2, top - 0.089, 0);
}

/**
 * How far a point is from a head's skin, m, negative inside, in the head's
 * own frame: what the helmet's straps and the glasses are fitted to. Read
 * off the plane of the nearest vertex, close enough at the mesh's fineness
 */
export function headDistance(face: number) {
  const head = pack<HeadMeta>(`head-${face}.bin`);
  const position = head.points('head.a');
  const normal = head.directions('head.an');
  const [jx, jy, jz] = head.meta.joint;
  const cell = 0.02;
  const cells = new Map<string, number[]>();
  const keyOf = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const slot = (x: number) => Math.floor(x / cell);
  for (let v = 0; v < position.count; v += 1) {
    const key = keyOf(
      slot(position.getX(v) - jx),
      slot(position.getY(v) - jy),
      slot(position.getZ(v) - jz),
    );
    const list = cells.get(key);
    if (list) list.push(v);
    else cells.set(key, [v]);
  }
  return (x: number, y: number, z: number) => {
    let best = -1;
    let nearest = Infinity;
    const [cx, cy, cz] = [slot(x), slot(y), slot(z)];
    for (let ring = 0; ring < 8; ring += 1) {
      // One ring past the first hit: a neighbour's corner may be nearer
      if (nearest < ((ring - 1) * cell) ** 2) break;
      for (let i = -ring; i <= ring; i += 1)
        for (let j = -ring; j <= ring; j += 1)
          for (let k = -ring; k <= ring; k += 1) {
            if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== ring)
              continue;
            for (const v of cells.get(keyOf(cx + i, cy + j, cz + k)) ?? []) {
              const d =
                (position.getX(v) - jx - x) ** 2 +
                (position.getY(v) - jy - y) ** 2 +
                (position.getZ(v) - jz - z) ** 2;
              if (d < nearest) {
                nearest = d;
                best = v;
              }
            }
          }
    }
    if (best < 0) return 0.15;
    const out =
      (x + jx - position.getX(best)) * normal.getX(best) +
      (y + jy - position.getY(best)) * normal.getY(best) +
      (z + jz - position.getZ(best)) * normal.getZ(best);
    // Far off, the distance itself; close, the height over the surface
    const far = Math.sqrt(nearest);
    return far > 0.012 ? Math.sign(out) * far : out;
  };
}

// The maps ---------------------------------------------------------------

const maps = new Map<string, { value: THREE.Texture }>();

/**
 * A map, as a uniform shared by every material that reads it: a plain
 * colour until the image is there, so a rider is never drawn from nothing
 */
export function peopleMap(
  name: string,
  blank: [number, number, number, number],
  srgb = false,
): { value: THREE.Texture } {
  const known = maps.get(name);
  if (known) return known;
  const plain = new THREE.DataTexture(new Uint8Array(blank), 1, 1);
  plain.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  plain.needsUpdate = true;
  const uniform: { value: THREE.Texture } = { value: plain };
  maps.set(name, uniform);
  if (typeof document !== 'undefined')
    new THREE.TextureLoader().load(urlOf(`${name}.webp`), (texture) => {
      texture.colorSpace = plain.colorSpace;
      texture.anisotropy = 8;
      uniform.value = texture;
      plain.dispose();
    });
  return uniform;
}
