import * as THREE from 'three';

import { rng } from '../../scene/random';
import { withAtmosphere } from './atmosphere';
import {
  type Random,
  facet,
  fill,
  limb,
  lump,
  merge,
  mergeVertices,
  noise3,
  shade,
  srgb,
} from './shapes';
import { islandUniforms } from './shared';

/**
 * The island's nature kit, generated: a cartoon Mediterranean flora. Plump
 * crowns built from soft lumps, branching trunks, drooping fir tiers, flame
 * cypresses, olive and umbrella pines, flowering bushes, mossy rocks,
 * curved grass and five-petal flowers. Coloured per vertex (shade below,
 * light above, warm on the sun's side), one material for the lot, no
 * texture: a coherent family because it is one generator.
 *
 * Three levels of detail per tree: near (subdivided, casting shadows), mid
 * (the same, coarser), far (one lump in the crown's colours).
 */

export interface ModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

/** A model at three levels of detail: near (shadows), mid, far */
export interface NatureModel {
  name: string;
  near: ModelPart[];
  mid: ModelPart[];
  far: ModelPart[];
}

export type NatureSet = Map<string, NatureModel>;

/** Detail: 0 far, 1 mid, 2 near */
type Detail = 0 | 1 | 2;

const BARK = {
  dark: srgb(0x5c4a3b),
  light: srgb(0xa08568),
  olive: srgb(0x8a8270),
  poplar: srgb(0xa29e8e),
};

/** Crown palettes, dark (inside, below) to light (top, rim) */
const LEAVES = {
  spring: [srgb(0x37602a), srgb(0xa9c65a)],
  deep: [srgb(0x2a5023), srgb(0x82a948)],
  golden: [srgb(0x47681d), srgb(0xc9d65a)],
  olive: [srgb(0x44563a), srgb(0xa9bb8e)],
  fir: [srgb(0x163f2b), srgb(0x5f9f52)],
  stone: [srgb(0x2c5a2a), srgb(0x8fbf5a)],
  cypress: [srgb(0x163a24), srgb(0x4f8a3e)],
  bush: [srgb(0x32592a), srgb(0x95b555)],
  holm: [srgb(0x1c4420), srgb(0x5e8f3c)],
  poplar: [srgb(0x35612c), srgb(0xbcd47e)],
  plane: [srgb(0x345d2a), srgb(0xa3c058)],
  hedge: [srgb(0x2a5023), srgb(0x84a84a)],
  vine: [srgb(0x2c4d22), srgb(0x88a84a)],
  reeds: [srgb(0x3d6a2a), srgb(0xcfc77e)],
  lavender: [srgb(0x3a5a36), srgb(0x8aac78)],
};
/** Garrigue scrub: rosemary, thyme, cistus, lentisk */
const SCRUB = [
  [srgb(0x34503a), srgb(0x93ab8c)],
  [srgb(0x4f5a3c), srgb(0xa6a878)],
  [srgb(0x3a5a2c), srgb(0x9cb86a)],
  [srgb(0x2b4a26), srgb(0x7a9a52)],
];
const BLOSSOM = [srgb(0xe8508a), srgb(0xf5d33a), srgb(0xc06ad8)];
const PETALS = [srgb(0xe2352c), srgb(0xfaf6ea), srgb(0xf4c430), srgb(0x9d7be0)];

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Crown lumps: subdivided twice up close, once in the middle distance */
const lower = (detail: Detail) => detail as Detail;

/** Bark: faceted, dark at the foot */
function bark(
  geometry: THREE.BufferGeometry,
  random: Random,
  light = BARK.light,
) {
  return shade(facet(geometry), BARK.dark, light, {
    random,
    jitter: 0.15,
    perFace: true,
    warm: 0.2,
  });
}

/**
 * A crown: lumps clustered around a centre, the biggest in the middle,
 * squashed a little. Shaded as one so the gradient runs over the whole.
 */
function crown(
  random: Random,
  detail: Detail,
  centre: THREE.Vector3,
  radius: number,
  lumps: number,
  palette: THREE.Color[],
  squash = 0.82,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < lumps; i += 1) {
    const angle = (i / lumps) * Math.PI * 2 + random() * 0.8;
    const out = i === 0 ? 0 : radius * (0.45 + random() * 0.25);
    const r = radius * (i === 0 ? 0.85 : 0.5 + random() * 0.22);
    const piece = lump(r, detail, 0.18, random() * 50);
    piece.scale(1, squash, 1);
    piece.translate(
      centre.x + Math.cos(angle) * out,
      centre.y + (i === 0 ? 0 : (random() - 0.35) * radius * 0.6),
      centre.z + Math.sin(angle) * out,
    );
    parts.push(piece);
  }
  return shade(merge(parts), palette[0], palette[1], { random, jitter: 0.08 });
}

/** A broadleaf: a trunk forking into branches, a plump crown over them */
function broadleaf(seed: number, detail: Detail, palette: THREE.Color[]) {
  const random = rng(seed);
  const height = 6 + random() * 2.5;
  const fork = height * 0.45;
  const segments = detail ? 8 : 5;
  const parts = [
    bark(limb(v3(0, -0.3, 0), v3(0, fork, 0), 0.42, 0.3, segments), random),
  ];
  for (let b = 0; b < 3; b += 1) {
    const angle = (b / 3) * Math.PI * 2 + random();
    const tip = v3(
      Math.cos(angle) * 1.6,
      height * 0.72 + random() * 0.8,
      Math.sin(angle) * 1.6,
    );
    parts.push(
      bark(
        limb(v3(0, fork - 0.2, 0), tip, 0.26, 0.12, segments, v3(0, 0.3, 0)),
        random,
      ),
    );
  }
  parts.push(
    crown(
      random,
      lower(detail),
      v3(0, height * 0.8, 0),
      2.7 + random() * 0.6,
      detail ? 7 : 4,
      palette,
    ),
  );
  return merge(parts);
}

/** A holm oak: a short stout trunk, a dense, dark, glossy evergreen dome */
function holmOak(seed: number, detail: Detail) {
  const random = rng(seed);
  const height = 6.5 + random() * 1.5;
  const fork = height * 0.36;
  const segments = detail ? 8 : 5;
  const parts = [
    bark(
      limb(
        v3(0, -0.3, 0),
        v3(0.1, fork, 0),
        0.46,
        0.34,
        segments,
        v3(0.12, 0, 0),
      ),
      random,
    ),
  ];
  for (let b = 0; b < 4; b += 1) {
    const angle = (b / 4) * Math.PI * 2 + random() * 0.6;
    const tip = v3(
      Math.cos(angle) * 1.5,
      height * 0.62 + random() * 0.6,
      Math.sin(angle) * 1.5,
    );
    parts.push(
      bark(
        limb(v3(0.1, fork - 0.2, 0), tip, 0.24, 0.1, segments, v3(0, 0.25, 0)),
        random,
      ),
    );
  }
  parts.push(
    crown(
      random,
      lower(detail),
      v3(0.1, height * 0.74, 0),
      3 + random() * 0.4,
      detail ? 9 : 5,
      LEAVES.holm,
      0.86,
    ),
  );
  return merge(parts);
}

/**
 * A grove olive: a short, thick, twisted bole splitting into two or three
 * stems, each carrying its own silvery clumps of foliage, with sky between
 * them, as an old pruned olive has.
 */
function olive(seed: number, detail: Detail) {
  const random = rng(seed);
  const segments = detail ? 7 : 5;
  const height = 3.6 + random() * 1.3;
  // Olive bark: grey, fissured, darker in the hollows of the twist
  const grey = (g: THREE.BufferGeometry) =>
    shade(facet(g), srgb(0x4a463c), srgb(0xa29b8a), {
      random,
      jitter: 0.18,
      perFace: true,
      warm: 0.2,
    });
  const base = v3((random() - 0.5) * 0.2, 0.7 + random() * 0.25, 0);
  const parts = [
    grey(limb(v3(0, -0.3, 0), base, 0.46, 0.34, segments, v3(0.14, 0, -0.1))),
  ];
  const leaves: THREE.BufferGeometry[] = [];
  const clump = (at: THREE.Vector3, size: number) => {
    const count = 2 + Math.floor(random() * 2);
    for (let l = 0; l < count; l += 1) {
      const piece = lump(
        size * (l ? 0.62 + random() * 0.2 : 1),
        Math.min(detail, 1) as Detail,
        0.26,
        random() * 60,
        2,
      );
      piece.scale(1, 0.72, 1);
      const a = random() * Math.PI * 2;
      piece.translate(
        at.x + (l ? Math.cos(a) * size * 0.7 : 0),
        at.y + (l ? (random() - 0.6) * size * 0.6 : 0),
        at.z + (l ? Math.sin(a) * size * 0.7 : 0),
      );
      leaves.push(piece);
    }
  };
  const stems = 2 + Math.floor(random() * 2);
  for (let s = 0; s < stems; s += 1) {
    const angle = (s / stems) * Math.PI * 2 + random() * 0.8;
    const spread = 0.5 + random() * 0.4;
    const top = v3(
      base.x + Math.cos(angle) * spread,
      height * 0.45 + random() * 0.3,
      Math.sin(angle) * spread,
    );
    // Each stem twists as it rises
    parts.push(
      grey(
        limb(
          v3(base.x, base.y - 0.15, base.z),
          top,
          0.26,
          0.16,
          segments,
          v3(-Math.sin(angle) * 0.24, 0, Math.cos(angle) * 0.24),
        ),
      ),
    );
    // Clumps low and high along the stem's branches: a round, airy head
    for (let c = 0; c < 2; c += 1) {
      const a = angle + (c - 0.5) * 1.3 + (random() - 0.5) * 0.4;
      const out = spread + 0.5 + random() * 0.6;
      const tip = v3(
        base.x + Math.cos(a) * out,
        height * (c ? 0.62 : 0.78) + random() * 0.35,
        Math.sin(a) * out,
      );
      parts.push(grey(limb(top, tip, 0.12, 0.05, Math.max(4, segments - 2))));
      clump(tip, 0.78 + random() * 0.22);
    }
  }
  clump(v3(base.x, height * 0.88, 0), 0.85);
  parts.push(
    shade(merge(leaves), LEAVES.olive[0], LEAVES.olive[1], {
      random,
      jitter: 0.1,
    }),
  );
  return merge(parts);
}

/**
 * A black poplar by the water: a straight grey trunk, a few low branches,
 * a tall loose column of light, silvery foliage.
 */
function poplar(seed: number, detail: Detail) {
  const random = rng(seed);
  const height = 14 + random() * 6;
  const segments = detail ? 8 : 5;
  const parts = [
    bark(
      limb(v3(0, -0.3, 0), v3(0.05, height * 0.55, 0), 0.4, 0.14, segments),
      random,
      BARK.poplar,
    ),
  ];
  for (let b = 0; b < 3; b += 1) {
    const angle = b * 2.1 + random();
    const y = 2.6 + b * 0.9;
    parts.push(
      bark(
        limb(
          v3(0, y, 0),
          v3(Math.cos(angle) * 0.9, y + 1.6, Math.sin(angle) * 0.9),
          0.1,
          0.04,
          Math.max(4, segments - 3),
        ),
        random,
        BARK.poplar,
      ),
    );
  }
  const lumps: THREE.BufferGeometry[] = [];
  const count = detail ? 12 : 6;
  for (let i = 0; i < count; i += 1) {
    const f = i / (count - 1);
    // Spindle-shaped: fullest a third of the way up, loose at the edges
    const r =
      (1.25 * Math.sin(Math.PI * (0.12 + f * 0.8)) * (1 - f * 0.3) + 0.35) *
      (0.75 + random() * 0.3);
    const piece = lump(r, lower(detail), 0.24, random() * 40);
    piece.scale(1, 1.4, 1);
    const angle = random() * Math.PI * 2;
    const off = r * (0.25 + 0.45 * random());
    piece.translate(
      Math.cos(angle) * off,
      5.2 + f * (height - 6.8) + (random() - 0.5) * 0.6,
      Math.sin(angle) * off,
    );
    lumps.push(piece);
  }
  parts.push(
    shade(merge(lumps), LEAVES.poplar[0], LEAVES.poplar[1], {
      random,
      jitter: 0.08,
    }),
  );
  return merge(parts);
}

/**
 * Plane tree bark, the way it peels: a smooth trunk in a jigsaw of rounded
 * patches, cream where the bark has just shed, pale olive and grey-green
 * where it is older, a few ochre flakes; the patches' edges soft, the
 * colours blended per vertex over a finely divided, smooth-shaded trunk.
 */
function camouflage(geometry: THREE.BufferGeometry, seed: number) {
  const g = mergeVertices(geometry);
  g.computeVertexNormals();
  const flat = g.toNonIndexed();
  const positions = flat.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const cream = srgb(0xe4ddc2);
  const olive = srgb(0xb5b28a);
  const grey = srgb(0x8d9179);
  const ochre = srgb(0xc6a46c);
  const c = new THREE.Color();
  const blend = (edge: number, value: number) =>
    Math.min(1, Math.max(0, (value - edge) / 0.08 + 0.5));
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    // Patches a hand or two across, a little taller than wide
    const n = noise3(x * 2.4 + seed, y * 1.5, z * 2.4);
    const m = noise3(x * 5.1, y * 3.2 + seed, z * 5.1);
    c.copy(grey)
      .lerp(olive, blend(-0.25, n))
      .lerp(cream, blend(0.12, n + m * 0.25))
      .lerp(ochre, blend(0.55, m) * 0.6);
    // Darker at the foot, where the soil splashes, and in the forks
    c.multiplyScalar(0.7 + 0.3 * Math.min(1, Math.max(0, (y + 0.3) / 2.2)));
    colours.set([c.r, c.g, c.b], i * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return flat;
}

/** A plane tree: a tall, clear, smooth trunk in patches, a broad high crown */
function plane(seed: number, detail: Detail) {
  const random = rng(seed);
  const height = 12 + random() * 3;
  const top = v3(0.15, height * 0.44, 0);
  const segments = detail === 2 ? 14 : detail ? 10 : 6;
  const rings = detail === 2 ? 14 : 4;
  // The trunk flares a little into its roots
  const trunk = limb(
    v3(0, -0.3, 0),
    top,
    0.62,
    0.42,
    segments,
    v3(0.15, 0, 0),
    rings,
  );
  const p = trunk.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) {
    const y = p.getY(i);
    const flare = 1 + 0.35 * Math.max(0, 1 - (y + 0.3) / 1.2) ** 2;
    p.setXYZ(i, p.getX(i) * flare, y, p.getZ(i) * flare);
  }
  const wood = [trunk];
  for (let b = 0; b < 4; b += 1) {
    const angle = (b / 4) * Math.PI * 2 + random() * 0.7;
    const tip = v3(
      top.x + Math.cos(angle) * (2.4 + random() * 0.8),
      height * 0.72 + random() * 0.8,
      Math.sin(angle) * (2.4 + random() * 0.8),
    );
    wood.push(
      limb(
        v3(top.x, top.y - 0.4, 0),
        tip,
        0.33,
        0.12,
        segments,
        v3(0, 0.5, 0),
        detail === 2 ? 8 : 4,
      ),
    );
  }
  return merge([
    camouflage(merge(wood), seed),
    crown(
      random,
      lower(detail),
      v3(top.x, height * 0.74, 0),
      4.6 + random() * 0.4,
      detail ? 11 : 5,
      LEAVES.plane,
      0.8,
    ),
  ]);
}

/** A fir: drooping tiers, each a skirt with a wavy, downturned rim */
function fir(seed: number, detail: Detail) {
  const random = rng(seed);
  const height = 9 + random() * 4;
  const tiers = 5 + Math.floor(random() * 2);
  const segments = detail === 2 ? 14 : detail ? 10 : 6;
  const trunk = bark(
    limb(v3(0, -0.3, 0), v3(0, height * 0.4, 0), 0.32, 0.22, detail ? 7 : 5),
    random,
  );
  const tierParts: THREE.BufferGeometry[] = [];
  for (let t = 0; t < tiers; t += 1) {
    const f = t / tiers;
    const radius = (2.6 + random() * 0.4) * (1 - f * 0.78);
    const tierHeight = (height * 0.62) / tiers + 1.3;
    const cone = new THREE.ConeGeometry(radius, tierHeight, segments, 2, true);
    const positions = cone.getAttribute('position');
    for (let i = 0; i < positions.count; i += 1) {
      const x = positions.getX(i);
      const y = positions.getY(i);
      const z = positions.getZ(i);
      // The rim droops and waves, like branches hanging under their weight
      if (y < -tierHeight / 2 + 1e-3) {
        const wave = 1 + Math.sin(Math.atan2(z, x) * segments * 0.5) * 0.08;
        positions.setXYZ(i, x * wave, y - 0.35 * wave, z * wave);
      }
    }
    cone.computeVertexNormals();
    cone.rotateY(random() * Math.PI);
    cone.translate(0, height * 0.22 + f * height * 0.66 + tierHeight / 2, 0);
    tierParts.push(cone);
  }
  const needles = shade(merge(tierParts), LEAVES.fir[0], LEAVES.fir[1], {
    random,
    jitter: 0.06,
  });
  return merge([trunk, needles]);
}

function stonePine(seed: number, detail: Detail) {
  const random = rng(seed);
  const height = 9 + random() * 2;
  const segments = detail ? 8 : 5;
  const top = v3(0.4, height * 0.75, 0);
  const parts = [
    bark(
      limb(v3(0, -0.3, 0), top, 0.38, 0.22, segments, v3(0.4, 0, 0)),
      random,
    ),
  ];
  for (let b = 0; b < 3; b += 1) {
    const angle = (b / 3) * Math.PI * 2;
    const tip = v3(
      0.4 + Math.cos(angle) * 2,
      height * 0.88,
      Math.sin(angle) * 2,
    );
    parts.push(bark(limb(top, tip, 0.16, 0.07, segments), random));
  }
  parts.push(
    crown(
      random,
      lower(detail),
      v3(0.4, height * 0.95, 0),
      3.6,
      detail ? 9 : 5,
      LEAVES.stone,
      0.42,
    ),
  );
  return merge(parts);
}

/** A cypress: a flame of lumps, narrowing to a point */
function cypress(seed: number, detail: Detail) {
  const random = rng(seed);
  const height = 9 + random() * 4;
  const parts: THREE.BufferGeometry[] = [];
  const count = detail ? 8 : 4;
  for (let i = 0; i < count; i += 1) {
    const f = i / (count - 1);
    // Full low down, tapering to a soft point: the cypress flame
    const r =
      1.3 * Math.sin(Math.PI * (0.22 + f * 0.6)) * (1 - f * 0.55) + 0.18;
    const piece = lump(r, lower(detail), 0.14, random() * 30);
    piece.scale(1, 1.55, 1);
    piece.translate(
      (random() - 0.5) * 0.18,
      3.0 + f * (height - 4.4),
      (random() - 0.5) * 0.18,
    );
    parts.push(piece);
  }
  const body = shade(merge(parts), LEAVES.cypress[0], LEAVES.cypress[1], {
    random,
    jitter: 0.06,
  });
  return merge([
    bark(limb(v3(0, -0.3, 0), v3(0, 3.1, 0), 0.22, 0.14, 7), random),
    body,
  ]);
}

/** A bush: a mound of lumps; some in flower */
function bush(seed: number, detail: Detail, blossom: THREE.Color | null) {
  const random = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const count = 4 + Math.floor(random() * 2);
  for (let i = 0; i < count; i += 1) {
    const piece = lump(
      0.7 + random() * 0.45,
      detail ? 1 : 0,
      0.22,
      random() * 40,
    );
    piece.scale(1, 0.72, 1);
    piece.translate(
      (random() - 0.5) * 1.6,
      0.5 + random() * 0.2,
      (random() - 0.5) * 1.6,
    );
    parts.push(piece);
  }
  const leaves = shade(merge(parts), LEAVES.bush[0], LEAVES.bush[1], {
    random,
    jitter: 0.1,
  });
  if (!blossom) return leaves;
  // Flowers dotted over the top of the mound
  const dots: THREE.BufferGeometry[] = [];
  const positions = leaves.getAttribute('position');
  for (let i = 0; i < positions.count; i += 1) {
    if (positions.getY(i) < 0.7 || random() > 0.22) continue;
    const dot = new THREE.IcosahedronGeometry(0.045 + random() * 0.025, 0);
    dot.translate(
      positions.getX(i),
      positions.getY(i) + 0.03,
      positions.getZ(i),
    );
    dots.push(fill(dot, blossom.clone().multiplyScalar(0.85 + random() * 0.3)));
  }
  return merge([leaves, ...dots]);
}

/**
 * A rock: a weathered limestone boulder. A finely subdivided lump, cut by a
 * few flat planes (the fractures that make a stone look like stone), its
 * faces shaded grey to warm ochre, lichen and moss on what looks up.
 */
function rock(seed: number, detail: Detail = 2) {
  const random = rng(seed);
  const stone = lump(1, detail === 2 ? 3 : 1, 0.22, random() * 20, 1.8);
  // Fractures: push every vertex beyond a plane back onto it
  const positions = stone.getAttribute('position');
  const cuts = Array.from({ length: 7 }, () => {
    const n = new THREE.Vector3(
      random() - 0.5,
      random() * 0.9 - 0.15,
      random() - 0.5,
    ).normalize();
    return { n, d: 0.5 + random() * 0.22 };
  });
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.count; i += 1) {
    v.fromBufferAttribute(positions, i);
    for (const { n, d } of cuts) {
      const over = v.dot(n) - d;
      if (over > 0) v.addScaledVector(n, -over);
    }
    positions.setXYZ(i, v.x, v.y, v.z);
  }
  // Each fracture its own flat face: split the shared vertices, then
  // average normals only within a face's plane
  const split = stone.toNonIndexed();
  split.computeVertexNormals();
  const sn = split.getAttribute('normal');
  const sp = split.getAttribute('position');
  for (let i = 0; i < sp.count; i += 1) {
    v.fromBufferAttribute(sp, i);
    for (const { n, d } of cuts)
      if (Math.abs(v.dot(n) - d) < 0.01) sn.setXYZ(i, n.x, n.y, n.z);
  }
  void stone;
  const shaped = split;
  shaped.scale(1.2 + random() * 0.5, 0.7 + random() * 0.3, 1 + random() * 0.4);
  shaped.rotateY(random() * Math.PI);
  shaped.translate(0, 0.25, 0);
  // Smooth-shaded where worn, flat on the fractures
  const painted = shade(shaped, srgb(0x3f3b37), srgb(0x857d71), {
    random,
    jitter: 0.06,
    warm: 0.5,
  });
  const normals = painted.getAttribute('normal');
  const faces = painted.getAttribute('position');
  const colours = painted.getAttribute('color') as THREE.BufferAttribute;
  const moss = srgb(0x5d8a35);
  const lichen = srgb(0xb9b48a);
  const c = new THREE.Color();
  for (let i = 0; i < normals.count; i += 1) {
    const up = normals.getY(i);
    const patch =
      Math.sin(faces.getX(i) * 3.1 + faces.getZ(i) * 2.3) * 0.5 + 0.5;
    c.fromBufferAttribute(colours, i);
    c.lerp(moss, Math.max(0, up - 0.55) * 2 * patch * 0.85);
    c.lerp(lichen, (1 - Math.abs(up)) * (1 - patch) * 0.25);
    colours.setXYZ(i, c.r, c.g, c.b);
  }
  return painted;
}

/**
 * A stone pine, the umbrella pine of the Mediterranean coast: a tall bare
 * trunk leaning seaward and a flat parasol of foliage.
 */
/** A blade of grass: a curved, tapering ribbon of three segments */
function blade(
  random: Random,
  height: number,
  leanScale = 1,
  widthScale = 1,
): THREE.BufferGeometry {
  const lean = (0.25 + random() * 0.35) * leanScale;
  const width = (0.05 + random() * 0.03) * widthScale;
  const points: number[] = [];
  const segments = 3;
  for (let s = 0; s <= segments; s += 1) {
    const t = s / segments;
    const x = lean * t * t * height;
    const w = width * (1 - t * 0.9);
    points.push(x, height * t, -w, x, height * t, w);
  }
  const index: number[] = [];
  for (let s = 0; s < segments; s += 1) {
    const a = s * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(points, 3),
  );
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Lit as the ground it grows from: a blade's own normal, on edge to the
 * sun, turns every clump into a dark brush
 */
function litFromAbove(geometry: THREE.BufferGeometry) {
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i += 1) {
    const n = v3(normal.getX(i), 0, normal.getZ(i)).multiplyScalar(0.35);
    n.y = 1;
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

/** A tuft: a dozen curved blades, darker at the foot */
function tuft(seed: number) {
  const random = rng(seed);
  const blades: THREE.BufferGeometry[] = [];
  const count = 9 + Math.floor(random() * 5);
  for (let b = 0; b < count; b += 1) {
    const g = blade(random, 0.35 + random() * 0.4);
    g.rotateY(random() * Math.PI * 2);
    g.translate((random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3);
    blades.push(g);
  }
  return litFromAbove(
    shade(merge(blades), srgb(0x55782f), srgb(0xb3c266), {
      random,
      jitter: 0.1,
      warm: 0.2,
    }),
  );
}

/**
 * Tall wild grass, as on a verge the mower missed: long blades going to
 * seed, green at the foot and straw at the tips, a few seed heads above
 */
function meadowGrass(seed: number) {
  const random = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const count = 16 + Math.floor(random() * 6);
  for (let b = 0; b < count; b += 1) {
    const g = blade(random, 0.55 + random() * 0.45, 0.7, 0.8);
    g.rotateY(random() * Math.PI * 2);
    g.translate((random() - 0.5) * 0.45, 0, (random() - 0.5) * 0.45);
    parts.push(g);
  }
  const grass = litFromAbove(
    shade(merge(parts), srgb(0x5f7a35), srgb(0xd9cd84), {
      random,
      jitter: 0.12,
      warm: 0.35,
    }),
  );
  const heads: THREE.BufferGeometry[] = [grass];
  for (let f = 0; f < 4; f += 1) {
    const h = 0.8 + random() * 0.35;
    const x = (random() - 0.5) * 0.4;
    const z = (random() - 0.5) * 0.4;
    heads.push(
      fill(
        new THREE.CylinderGeometry(0.008, 0.012, h, 3).translate(x, h / 2, z),
        srgb(0x8f9a4e),
      ),
      fill(
        new THREE.SphereGeometry(0.03, 4, 3)
          .scale(1, 3, 1)
          .translate(x, h + 0.06, z),
        srgb(0xc9b77a),
      ),
    );
  }
  return merge(heads);
}

/** Wild flowers: a tuft and a few stems, each with a five-petal head */
function flowers(seed: number, petal: THREE.Color) {
  const random = rng(seed);
  const parts = [tuft(seed + 1)];
  for (let f = 0; f < 4; f += 1) {
    const h = 0.45 + random() * 0.3;
    const x = (random() - 0.5) * 0.45;
    const z = (random() - 0.5) * 0.45;
    parts.push(
      fill(
        new THREE.CylinderGeometry(0.012, 0.015, h, 4).translate(x, h / 2, z),
        LEAVES.bush[0],
      ),
    );
    for (let p = 0; p < 5; p += 1) {
      const angle = (p / 5) * Math.PI * 2;
      const leaf = new THREE.SphereGeometry(0.05, 5, 3);
      leaf.scale(1, 0.35, 0.6);
      leaf.rotateY(-angle);
      leaf.translate(Math.cos(angle) * 0.05 + x, h, Math.sin(angle) * 0.05 + z);
      parts.push(
        fill(leaf, petal.clone().multiplyScalar(0.9 + random() * 0.15)),
      );
    }
    parts.push(
      fill(
        new THREE.IcosahedronGeometry(0.03, 0).translate(x, h + 0.015, z),
        srgb(0xf2b021),
      ),
    );
  }
  return merge(parts);
}

/** Reeds: a clump of tall, straight blades and a few brown cattails */
function reeds(seed: number) {
  const random = rng(seed);
  const blades: THREE.BufferGeometry[] = [];
  const count = 14 + Math.floor(random() * 6);
  for (let b = 0; b < count; b += 1) {
    const g = blade(random, 1.1 + random() * 1.1, 0.22, 0.7);
    g.rotateY(random() * Math.PI * 2);
    g.translate((random() - 0.5) * 0.45, 0, (random() - 0.5) * 0.45);
    blades.push(g);
  }
  const parts = [
    shade(merge(blades), LEAVES.reeds[0], LEAVES.reeds[1], {
      random,
      jitter: 0.12,
      warm: 0.2,
    }),
  ];
  const tails = 2 + Math.floor(random() * 3);
  for (let t = 0; t < tails; t += 1) {
    const h = 1.5 + random() * 0.8;
    const x = (random() - 0.5) * 0.35;
    const z = (random() - 0.5) * 0.35;
    parts.push(
      fill(
        new THREE.CylinderGeometry(0.01, 0.014, h, 4).translate(x, h / 2, z),
        LEAVES.reeds[0],
      ),
      fill(
        new THREE.CylinderGeometry(0.038, 0.038, 0.24, 6).translate(
          x,
          h - 0.22,
          z,
        ),
        srgb(0x6b4126),
      ),
    );
  }
  return merge(parts);
}

/**
 * Garrigue scrub: a low cushion of grey-green lumps, rosemary, thyme,
 * cistus or lentisk; the thyme and the cistus in tiny flower.
 */
function shrub(seed: number, detail: Detail, kind: number) {
  const random = rng(seed);
  const size = 0.45 + random() * 0.5;
  const palette = SCRUB[kind];
  const parts: THREE.BufferGeometry[] = [];
  // Many small faceted clumps: the low-poly read of a mass of little leaves
  const count = detail ? 14 + Math.floor(random() * 4) : 6;
  for (let i = 0; i < count; i += 1) {
    const r = size * (detail ? 0.13 + random() * 0.09 : 0.24 + random() * 0.08);
    const piece = lump(r, 0, 0.3, random() * 40, 3);
    piece.scale(1, 0.9, 1);
    const a = random() * Math.PI * 2;
    const out = Math.sqrt(random()) * size * 0.42;
    piece.translate(
      Math.cos(a) * out,
      r * 0.7 + (1 - out / (size * 0.42)) * size * 0.22,
      Math.sin(a) * out,
    );
    parts.push(piece);
  }
  // Faceted shading: a scrub of small leaves, not a smooth stone
  const leaves = shade(merge(parts), palette[0], palette[1], {
    random,
    jitter: 0.22,
    perFace: true,
  });
  // Sprigs of needles and small leaves poking out: scrub, not a stone
  const sprigs: THREE.BufferGeometry[] = [];
  const sprigCount = detail ? 14 : 0;
  for (let b = 0; b < sprigCount; b += 1) {
    const g = blade(random, size * (0.16 + random() * 0.12), 0.6, 0.45);
    const a = random() * Math.PI * 2;
    const out = Math.sqrt(random()) * size * 0.38;
    g.rotateY(random() * Math.PI * 2);
    g.translate(
      Math.cos(a) * out,
      size * 0.18 + (1 - out / (size * 0.38)) * size * 0.2,
      Math.sin(a) * out,
    );
    sprigs.push(g);
  }
  const body = sprigs.length
    ? merge([
        leaves,
        shade(
          merge(sprigs),
          palette[0].clone().lerp(palette[1], 0.45),
          palette[1],
          {
            random,
            jitter: 0.1,
          },
        ),
      ])
    : leaves;
  const flower =
    kind === 1 ? srgb(0xd99ad0) : kind === 2 ? srgb(0xf8f4ec) : null;
  if (!flower || !detail) return body;
  const dots: THREE.BufferGeometry[] = [];
  const positions = leaves.getAttribute('position');
  leaves.computeBoundingBox();
  const top = leaves.boundingBox!.max.y;
  for (let i = 0; i < positions.count && dots.length < 22; i += 7) {
    if (positions.getY(i) < top * 0.55 || random() > 0.6) continue;
    const dot = new THREE.OctahedronGeometry(kind === 2 ? 0.032 : 0.02, 0);
    if (kind === 2) dot.scale(1, 0.4, 1);
    dot.translate(
      positions.getX(i),
      positions.getY(i) + 0.01,
      positions.getZ(i),
    );
    dots.push(fill(dot, flower.clone().multiplyScalar(0.9 + random() * 0.15)));
  }
  return merge([body, ...dots]);
}

/**
 * Lavender: a grey-green cushion bristling with purple spikes, each spike a
 * single tapering ribbon (the material is double-sided). Cheap enough to
 * plant by the thousand.
 */
function lavender(seed: number, detail: Detail) {
  const random = rng(seed);
  const tufts: THREE.BufferGeometry[] = [];
  const clumps = detail ? 7 : 1;
  for (let t = 0; t < clumps; t += 1) {
    const a = (t / (clumps - 1 || 1)) * Math.PI * 2 + random() * 0.5;
    const ring = detail && t ? 0.2 : 0;
    const piece = lump(
      detail ? 0.13 + random() * 0.03 : 0.33,
      0,
      0.3,
      random() * 30,
      3,
    );
    piece.scale(1, 0.85, 1);
    piece.translate(
      Math.cos(a) * ring,
      detail ? (t ? 0.11 : 0.19) : 0.14,
      Math.sin(a) * ring,
    );
    tufts.push(piece);
  }
  const cushion = shade(merge(tufts), LEAVES.lavender[0], LEAVES.lavender[1], {
    random,
    jitter: 0.15,
    perFace: true,
  });
  const positions: number[] = [];
  const colours: number[] = [];
  const stem = srgb(0x6f8766);
  const flower = srgb(0x9b80da);
  const tip = srgb(0x7656c2);
  const count = detail ? 30 : 12;
  for (let k = 0; k < count; k += 1) {
    const theta = random() * Math.PI * 2;
    const phi = Math.sqrt(random()) * 0.95;
    const start = v3(
      Math.sin(phi) * Math.cos(theta) * 0.3,
      0.15 + Math.cos(phi) * 0.17,
      Math.sin(phi) * Math.sin(theta) * 0.3,
    );
    const dir = v3(
      Math.sin(phi) * Math.cos(theta) * 0.7,
      1,
      Math.sin(phi) * Math.sin(theta) * 0.7,
    ).normalize();
    const length = 0.24 + random() * 0.1;
    // The ribbon's width runs across the spike, square to a random side
    const side = v3(Math.cos(theta + 1.7), 0, Math.sin(theta + 1.7))
      .cross(dir)
      .normalize();
    const ring = [
      { t: 0, w: 0.006, c: stem },
      { t: 0.5, w: 0.006, c: stem },
      { t: 0.56, w: 0.016, c: flower },
      { t: 1, w: 0.004, c: tip },
    ].map(({ t, w, c }) => {
      const centre = start.clone().addScaledVector(dir, length * t);
      return {
        a: centre.clone().addScaledVector(side, -w),
        b: centre.clone().addScaledVector(side, w),
        c,
      };
    });
    for (let s = 0; s < 3; s += 1) {
      const p = ring[s];
      const q = ring[s + 1];
      for (const [v, c] of [
        [p.a, p.c],
        [p.b, p.c],
        [q.b, q.c],
        [p.a, p.c],
        [q.b, q.c],
        [q.a, q.c],
      ] as const) {
        positions.push(v.x, v.y, v.z);
        colours.push(c.r, c.g, c.b);
      }
    }
  }
  const spikes = new THREE.BufferGeometry();
  spikes.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  spikes.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  spikes.computeVertexNormals();
  return merge([cushion, spikes]);
}

/**
 * A continuous body of leaves along x: a box rounded in section, pushed in
 * and out by noise, its ends drawn in a little past ±length / 2 so bays
 * chained end to end overlap without a seam. Hedges and vine cordons.
 */
function leafyBand(
  length: number,
  height: number,
  width: number,
  seed: number,
  detail: Detail,
  wobble: number,
): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(
    length + 0.3,
    height,
    width,
    detail ? Math.round(length * 2.2) : Math.round(length * 0.9),
    detail ? 4 : 2,
    detail ? 3 : 2,
  );
  const welded = mergeVertices(box);
  const positions = welded.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.count; i += 1) {
    v.fromBufferAttribute(positions, i);
    // Round the section: a superellipse through the box's corners
    const sy = v.y / (height / 2);
    const sz = v.z / (width / 2);
    const r = Math.hypot(sy, sz) || 1;
    const k = Math.max(Math.abs(sy), Math.abs(sz)) / r;
    v.y *= 0.55 + 0.45 * k;
    v.z *= 0.55 + 0.45 * k;
    // The flat bottom stays flat: it sits on the ground or on the stocks
    if (sy < -0.99) v.y = -height / 2;
    // Ends drawn in past the bay, so the joints overlap smoothly
    const over = Math.max(0, Math.abs(v.x) - length / 2 + 0.05) / 0.2;
    const taper = 1 - 0.35 * Math.min(1, over);
    v.y = -height / 2 + (v.y + height / 2) * (0.85 + 0.15 * taper);
    v.z *= taper;
    // Lumpy: two octaves of noise along the normal-ish direction
    const n =
      noise3(v.x * 1.3 + seed, v.y * 1.6, v.z * 1.6) * 0.7 +
      noise3(v.x * 3.1, v.y * 3.3 + seed, v.z * 3.3) * 0.3;
    const out = 1 + n * wobble;
    v.z *= out;
    if (sy > -0.99)
      v.y = -height / 2 + (v.y + height / 2) * (1 + n * wobble * 0.6);
    positions.setXYZ(i, v.x, v.y, v.z);
  }
  welded.computeVertexNormals();
  return welded;
}

/**
 * A 6 m bay of a trained vine row, along x and centred so bays chain end to
 * end: a post at its start, two wires, five gnarled stocks, the leafy
 * cordon over them, grape bunches hanging under the leaves.
 */
function vineRow(seed: number, detail: Detail) {
  const random = rng(seed);
  const wood = srgb(0x8b7a62);
  const parts = [
    shade(
      limb(v3(-3, -0.4, 0), v3(-3, 1.75, 0), 0.055, 0.05, detail ? 6 : 4),
      wood.clone().multiplyScalar(0.7),
      wood,
      { random, perFace: true },
    ),
  ];
  for (const y of [0.74, 1.3])
    parts.push(
      fill(
        new THREE.CylinderGeometry(0.007, 0.007, 6, 3, 1, true)
          .rotateZ(Math.PI / 2)
          .translate(0, y, 0),
        srgb(0x8d9196),
      ),
    );
  const leaves: THREE.BufferGeometry[] = [];
  const grapes: THREE.BufferGeometry[] = [];
  for (let s = 0; s < 5; s += 1) {
    const x = -2.4 + s * 1.2;
    const head = v3(x + (random() - 0.5) * 0.1, 0.72, 0);
    // The stock: short and twisted, its arms hidden in the leaves
    parts.push(
      bark(
        limb(
          v3(x, -0.1, 0),
          head,
          0.06,
          0.045,
          3,
          v3((random() - 0.5) * 0.14, 0, (random() - 0.5) * 0.1),
        ),
        random,
      ),
    );
    if (detail && random() < 0.75) {
      const bunch = lump(0.075, 0, 0.35, random() * 20, 4);
      bunch.scale(1, 1.6, 1);
      bunch.translate(
        x + 0.3 + (random() - 0.5) * 0.3,
        0.56,
        (random() < 0.5 ? -1 : 1) * 0.16,
      );
      grapes.push(bunch);
    }
  }
  leaves.push(
    leafyBand(6, 1.0, 0.62, seed, detail, 0.42).translate(0, 1.12, 0),
  );
  parts.push(
    shade(merge(leaves), LEAVES.vine[0], LEAVES.vine[1], {
      random,
      jitter: 0.1,
    }),
  );
  if (grapes.length)
    parts.push(
      shade(merge(grapes), srgb(0x2a1838), srgb(0x6a4290), {
        random,
        perFace: true,
      }),
    );
  return merge(parts);
}

/** A vine row from afar: one long, low strip of leaves */
function vineRowFar() {
  const g = lump(0.5, 0, 0.06, 7);
  g.scale(6.2, 1, 0.58).translate(0, 1.1, 0);
  return shade(g, LEAVES.vine[0], LEAVES.vine[1], { jitter: 0.04 });
}

/**
 * A 6 m bay of hedge along x, centred, its ends full so bays chain into a
 * continuous hedgerow: lumps of leaves, one variant in hawthorn blossom,
 * one with a young tree growing out of it.
 */
function hedge(seed: number, detail: Detail, variant: number) {
  const random = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    leafyBand(6, 1.75, 1.15, seed, detail, 0.34).translate(0, 0.82, 0),
  );
  // A few crowns on top break the line, as on a hedge not cut for a while
  for (let i = 0; i < 3; i += 1) {
    const r = 0.45 + random() * 0.2;
    const piece = lump(r, detail ? 1 : 0, 0.25, random() * 40, 1.9);
    piece.scale(1.2, 0.8, 1);
    piece.translate(
      -2 + i * 2 + (random() - 0.5) * 0.8,
      1.6,
      (random() - 0.5) * 0.3,
    );
    parts.push(piece);
  }
  const leaves = shade(merge(parts), LEAVES.hedge[0], LEAVES.hedge[1], {
    random,
    jitter: 0.1,
  });
  const extra: THREE.BufferGeometry[] = [];
  if (variant === 1) {
    const positions = leaves.getAttribute('position');
    const most = detail ? 90 : 30;
    for (let i = 0; i < positions.count && extra.length < most; i += 5) {
      if (positions.getY(i) < 0.9 || random() > 0.55) continue;
      const dot = new THREE.OctahedronGeometry(0.04 + random() * 0.015, 0);
      dot.translate(
        positions.getX(i),
        positions.getY(i) + 0.02,
        positions.getZ(i),
      );
      extra.push(
        fill(dot, srgb(0xf8f5ee).multiplyScalar(0.9 + random() * 0.1)),
      );
    }
  }
  if (variant === 2) {
    extra.push(
      bark(
        limb(v3(0.8, 0.3, 0), v3(0.95, 3.4, 0.05), 0.16, 0.1, detail ? 7 : 5),
        random,
      ),
      crown(
        random,
        lower(detail),
        v3(0.95, 3.9, 0.05),
        1.5,
        detail ? 6 : 3,
        LEAVES.spring,
      ),
    );
  }
  return merge([leaves, ...extra]);
}

/** A hedge from afar: one long lump, a lump on top for the tree */
function hedgeFar(variant: number) {
  const g = lump(0.5, 0, 0.1, 3 + variant);
  g.scale(6.3, 1.85, 1.3).translate(0, 0.9, 0);
  const parts = [shade(g, LEAVES.hedge[0], LEAVES.hedge[1], { jitter: 0.05 })];
  if (variant === 2) {
    const top = lump(1.4, 0, 0.1, 9);
    top.scale(1, 0.85, 1).translate(0.95, 3.9, 0.05);
    parts.push(
      shade(top, LEAVES.spring[0], LEAVES.spring[1], { jitter: 0.05 }),
    );
  }
  return merge(parts);
}

/**
 * A tree seen from a kilometre: one lump of the crown's size and colours,
 * the trunk gone. A few dozen triangles where the near model has thousands.
 */
function farCrown(
  near: THREE.BufferGeometry,
  palette: THREE.Color[],
  cone = false,
) {
  near.computeBoundingBox();
  const box = near.boundingBox!;
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const geometry = cone
    ? new THREE.ConeGeometry(0.5, 1, 7, 1)
    : lump(0.5, 0, 0.1, 3);
  const bottom = box.min.y + size.y * (cone ? 0.15 : 0.35);
  geometry.scale(size.x * 0.9, box.max.y - bottom, size.z * 0.9);
  geometry.translate(centre.x, (box.max.y + bottom) / 2, centre.z);
  return shade(geometry, palette[0], palette[1], { jitter: 0.05 });
}

/**
 * The plants' surfaces, textured as the ground is with its grass: in the
 * world's metres, so a big crown and a small one show leaves of one size.
 * The foliage (the green of it) in clumps of leaves, lit at their middles,
 * shadowed in the hollows between them, a fine grain of single leaves over
 * them, the tips warmer; the wood in streaks of bark. It fades out with
 * distance, where it would only shimmer.
 */
const KIT_TEXTURE_GLSL = /* glsl */ `
float kitHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
vec3 kitHash3(vec3 p) {
  return vec3(kitHash(p), kitHash(p + 17.13), kitHash(p + 41.71));
}
float kitNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(kitHash(i), kitHash(i + vec3(1, 0, 0)), u.x),
        mix(kitHash(i + vec3(0, 1, 0)), kitHash(i + vec3(1, 1, 0)), u.x), u.y),
    mix(mix(kitHash(i + vec3(0, 0, 1)), kitHash(i + vec3(1, 0, 1)), u.x),
        mix(kitHash(i + vec3(0, 1, 1)), kitHash(i + vec3(1, 1, 1)), u.x), u.y),
    u.z);
}
/**
 * The leaves: one per cell, long and narrow, lying its own way, the ones
 * drawn over the others picked at random. Gives the leaf's own numbers and
 * where along it this is (w, -1 to 1), or w = 2 in a gap between them
 */
vec4 kitLeaf(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec4 leaf = vec4(0.5, 0.5, 0.0, 2.0);
  float over = -1.0;
  for (int z = -1; z <= 1; z++)
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) {
        vec3 cell = vec3(float(x), float(y), float(z));
        vec3 h = kitHash3(i + cell);
        vec3 d = f - cell - h;
        float along = dot(d, normalize(h.yzx - 0.5 + 1e-3)) / 0.9;
        float across = dot(d, d) - along * along * 0.81;
        // Pointed at both ends
        float width = 0.52 * (1.0 - along * along);
        if (h.z > over && abs(along) < 1.0 && across < width * width) {
          over = h.z;
          leaf = vec4(h, along);
        }
      }
  return leaf;
}
/** How much the leaves turn the surface's normal, in the world's axes */
vec3 kitTurn = vec3(0.0);
void kitTexture(inout vec3 colour, vec3 p, vec3 n, float distance, float facing) {
  float near = 1.0 - smoothstep(150.0, 420.0, distance);
  if (near <= 0.0) return;
  float leafy = smoothstep(0.015, 0.08, colour.g - max(colour.r, colour.b));
  if (leafy > 0.0) {
    // Boughs: soft swells of light over the crown, deep between them
    float swell = smoothstep(0.22, 0.78, kitNoise(p * 1.9));
    vec3 leafed = colour * (0.76 + 0.36 * swell);
    float detail = 1.0 - smoothstep(90.0, 170.0, distance);
    if (detail > 0.0) {
      // Leaves, each lying its own way: they catch the light one by one,
      // the crown's depth dark between them, its outline ragged
      // Further off a leaf is less than a pixel: sprays of them instead, the
      // change-over broken up so no line shows it
      float size = distance < 26.0 + 16.0 * kitNoise(p * 1.3) ? 7.5 : 3.6;
      vec4 leaf = kitLeaf(p * size);
      bool gap = leaf.w > 1.5;
      #ifdef KIT_LEAFY
      if (leafy > 0.5 && facing < (gap ? 0.6 : 0.42 * leaf.x) * detail) discard;
      #endif
      float tone = gap ? 0.66 : 0.84 + 0.26 * leaf.y + 0.12 * leaf.w;
      leafed *= mix(1.0, tone, detail);
      if (!gap) {
        leafed = mix(leafed, leafed * vec3(1.14, 1.07, 0.75), detail * step(0.8, leaf.x) * 0.4);
        kitTurn = (leaf.xyz - 0.5) * 0.85 * detail * leafy;
      }
    }
    // The tops a touch warmer, as in the sun
    leafed = mix(leafed, leafed * vec3(1.08, 1.05, 0.88), swell * 0.4 * max(n.y, 0.0));
    colour = mix(colour, leafed, leafy * near);
  }
  // The rest, bark and stone: streaks up the wood, a fine grain
  float wood = (1.0 - leafy) * near;
  if (wood > 0.0) {
    float streak = kitNoise(vec3(p.x * 9.0, p.y * 1.4, p.z * 9.0));
    float grain = kitNoise(p * 14.0);
    colour *= mix(1.0, (0.8 + 0.3 * streak) * (0.92 + 0.14 * grain), wood);
  }
}
`;

/**
 * Wind in the vertex shader: the whole plant leans with gusts that travel
 * across the island, more the higher up; grass tips sway on their own.
 * Light in the fragment shader: a little through the leaves, never black,
 * and a soft rim on the silhouettes, the cartoon outline.
 */
function kitMaterial({
  stiff = false,
  leafy = false,
} = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0,
    // Grass blades and petals are single faces
    side: THREE.DoubleSide,
  });
  // Posts and wires: no grass sway low down, only the leaves above lean
  // Up close the outline is cut leaf by leaf. Only there: a material that
  // discards costs the GPU its early depth test
  material.defines = {
    ...(stiff && { KIT_STIFF: '' }),
    ...(leafy && { KIT_LEAFY: '' }),
  };
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader);
    shader.uniforms.uTime = islandUniforms.uTime;
    shader.uniforms.uWind = islandUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nuniform float uWind;\nvarying vec3 vKitPos;\nvarying vec3 vKitNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  // Where this point is in the world, before the wind: the leaves' and
  // the bark's pattern stays on the plant as it sways
  vec4 kitWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  kitWorld = instanceMatrix * kitWorld;
  #endif
  vKitPos = (modelMatrix * kitWorld).xyz;
  vec3 kitNormal = objectNormal;
  #ifdef USE_INSTANCING
  kitNormal = mat3(instanceMatrix) * kitNormal;
  #endif
  vKitNormal = mat3(modelMatrix) * kitNormal;
}
{
  #ifdef USE_INSTANCING
  vec2 anchor = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  #else
  vec2 anchor = vec2(0.0);
  #endif
  float gust = sin(uTime * 1.2 + anchor.x * 0.02 + anchor.y * 0.015) * 0.6 + sin(uTime * 2.6 + anchor.x * 0.06) * 0.2;
  float bend = max(transformed.y - 1.5, 0.0) * 0.012;
  #ifndef KIT_STIFF
  bend += smoothstep(0.1, 0.8, transformed.y) * (1.0 - smoothstep(0.9, 1.5, transformed.y)) * 0.12;
  #endif
  transformed.x += gust * bend * uWind;
  transformed.z += gust * bend * 0.5 * uWind;
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vKitPos;
varying vec3 vKitNormal;
${KIT_TEXTURE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
kitTexture(diffuseColor.rgb, vKitPos, normalize(vKitNormal), length(vViewPosition), abs(dot(normalize(vNormal), normalize(vViewPosition))));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
// Never flipped for a back face: what shows through the leaves is lit too
normal = normalize(vNormal + mat3(viewMatrix) * kitTurn);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  totalEmissiveRadiance += diffuseColor.rgb * 0.1;
  float rim = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * rim * 0.3;
}`,
      );
  };
  return material;
}

const VARIANTS = 4;

/** The kit, as the nature set the scatter layers draw */
export function buildKit(
  /** Only these models (the menu's small scene); all by default */
  only?: ReadonlySet<string>,
): NatureSet {
  const material = kitMaterial();
  const leafy = kitMaterial({ leafy: true });
  // Rocks: their moss is no foliage to cut leaves out of
  const plain = kitMaterial();
  const stiff = kitMaterial({ stiff: true });
  const set: NatureSet = new Map();
  const add = (
    name: string,
    make: (detail: Detail) => THREE.BufferGeometry,
    far?: (near: THREE.BufferGeometry) => THREE.BufferGeometry,
    own = material,
  ) => {
    if (only && !only.has(name)) return;
    const nearGeometry = make(2);
    // The middle distance and beyond get the coarse build: lumps of 20 faces
    const midGeometry = make(0);
    set.set(name, {
      name,
      near: [
        { geometry: nearGeometry, material: own === material ? leafy : own },
      ],
      mid: [
        { geometry: midGeometry, material: own === material ? leafy : own },
      ],
      far: [{ geometry: far ? far(nearGeometry) : midGeometry, material: own }],
    });
  };
  const broadleaves = [LEAVES.spring, LEAVES.deep, LEAVES.golden];
  for (let v = 0; v < VARIANTS; v += 1) {
    // Three broadleaves, the fourth a holm oak
    if (v < 3)
      add(
        `Broadleaf_${v}`,
        (d) => broadleaf(100 + v, d, broadleaves[v]),
        (n) => farCrown(n, broadleaves[v]),
      );
    else
      add(
        `Broadleaf_${v}`,
        (d) => holmOak(100 + v, d),
        (n) => farCrown(n, LEAVES.holm),
      );
    add(
      `Olive_${v}`,
      (d) => olive(150 + v, d),
      (n) => farCrown(n, LEAVES.olive),
    );
    add(
      `Pine_${v}`,
      (d) => fir(200 + v, d),
      (n) => farCrown(n, LEAVES.fir, true),
    );
    add(
      `Parasol_${v}`,
      (d) => stonePine(250 + v, d),
      (n) => farCrown(n, LEAVES.stone),
    );
    add(
      `Cypress_${v}`,
      (d) => cypress(300 + v, d),
      (n) => farCrown(n, LEAVES.cypress, true),
    );
    add(
      `Poplar_${v}`,
      (d) => poplar(350 + v, d),
      (n) => farCrown(n, LEAVES.poplar, true),
    );
    add(`Bush_${v}`, (d) => bush(400 + v, d, v === 0 ? null : BLOSSOM[v - 1]));
    add(`Shrub_${v}`, (d) => shrub(450 + v, d, v));
    add(`Rock_${v}`, (d) => rock(500 + v, d), undefined, plain);
    add(`Tuft_${v}`, () => tuft(600 + v));
    add(`Meadow_${v}`, () => meadowGrass(620 + v));
    add(`Reeds_${v}`, () => reeds(650 + v));
    add(`Flowers_${v}`, () => flowers(700 + v, PETALS[v % PETALS.length]));
  }
  for (let v = 0; v < 2; v += 1) {
    add(
      `Plane_${v}`,
      (d) => plane(750 + v, d),
      (n) => farCrown(n, LEAVES.plane),
    );
    add(`Lavender_${v}`, (d) => lavender(800 + v, d));
    add(`VineRow_${v}`, (d) => vineRow(850 + v, d), vineRowFar, stiff);
  }
  for (let v = 0; v < 3; v += 1)
    add(
      `Hedge_${v}`,
      (d) => hedge(900 + v, d, v),
      () => hedgeFar(v),
    );
  return set;
}

const variants = (name: string, count = VARIANTS) =>
  Array.from({ length: count }, (_, v) => `${name}_${v}`);

export const KIT = {
  broadleaf: variants('Broadleaf'),
  olive: variants('Olive'),
  pine: variants('Pine'),
  parasol: variants('Parasol'),
  cypress: variants('Cypress'),
  poplar: variants('Poplar'),
  plane: variants('Plane', 2),
  bush: variants('Bush'),
  shrub: variants('Shrub'),
  rock: variants('Rock'),
  tuft: variants('Tuft'),
  meadow: variants('Meadow'),
  reeds: variants('Reeds'),
  flowers: variants('Flowers'),
  lavender: variants('Lavender', 2),
  vineRow: variants('VineRow', 2),
  hedge: variants('Hedge', 3),
};
