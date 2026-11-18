import * as THREE from 'three';

import { rng } from '../../scene/random';
import type { NatureSet } from './kit';
import {
  type Random,
  fill,
  finish,
  limb,
  lump,
  merge,
  noise3,
  shade,
  srgb,
} from './shapes';
import { islandUniforms } from './shared';

/**
 * The island's life: sheep, goats and cows grazing, spectators at the tops
 * of the cols, gulls over the harbour and the cliffs. Animated in the
 * vertex shader, so a flock costs no more than its draw.
 *
 * Every vertex carries an `anim` attribute: what moves it (nothing, a head
 * grazing, a tail, an arm, a flag, a wing) and the pivot it turns around.
 * Each instance takes its own phase from where it stands, so no two sheep
 * lower their heads together.
 */

/** Detail: 0 for the mid and far distance, 2 up close */
type Detail = 0 | 2;

/** What moves a vertex: x the motion, yzw the pivot */
type Anim = [number, number, number, number];

const MOTION = {
  still: 0,
  graze: 1,
  tail: 2,
  wave: 3,
  clap: 4,
  wing: 5,
  flag: 6,
} as const;

const STILL: Anim = [MOTION.still, 0, 0, 0];

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A part, ready to merge: coloured (unless already shaded) and animated */
function part(
  geometry: THREE.BufferGeometry,
  colour: THREE.Color | null,
  anim: Anim = STILL,
): THREE.BufferGeometry {
  const g = colour ? fill(geometry, colour) : finish(geometry);
  const count = g.getAttribute('position').count;
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) data.set(anim, i * 4);
  g.setAttribute('anim', new THREE.BufferAttribute(data, 4));
  return g;
}

/**
 * Colours a part face by face from a function of the face's centre: crisp
 * patches (a cow's coat, a jersey's dots), darker towards the ground.
 */
function paintBy(
  geometry: THREE.BufferGeometry,
  colourAt: (x: number, y: number, z: number) => THREE.Color,
  floor: number,
  top: number,
): THREE.BufferGeometry {
  const g = finish(geometry);
  const positions = g.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < positions.count; i += 3) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = 0; k < 3; k += 1) {
      x += positions.getX(i + k) / 3;
      y += positions.getY(i + k) / 3;
      z += positions.getZ(i + k) / 3;
    }
    c.copy(colourAt(x, y, z));
    const up = Math.min(1, Math.max(0, (y - floor) / (top - floor)));
    c.multiplyScalar(0.72 + 0.34 * up);
    for (let k = 0; k < 3; k += 1) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

/** A sphere at a place, squashed */
function ball(
  r: number,
  x: number,
  y: number,
  z: number,
  segments = 8,
  scale = v3(1, 1, 1),
  /** A tilt around z, about the ball's own centre */
  tilt = 0,
) {
  return new THREE.SphereGeometry(r, segments, Math.max(4, segments - 2))
    .scale(scale.x, scale.y, scale.z)
    .rotateZ(tilt)
    .translate(x, y, z);
}

/** Cartoon eyes: a white and a pupil, looking forward along +z */
function eyes(
  x: number,
  y: number,
  z: number,
  size: number,
  anim: Anim,
  detail: Detail,
) {
  if (!detail) return [];
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(
      part(ball(size, side * x, y, z, 8), srgb(0xfbf8f2), anim),
      part(
        ball(size * 0.55, side * x * 1.02, y, z + size * 0.7, 6),
        srgb(0x1b1a1c),
        anim,
      ),
    );
  }
  return parts;
}

/** Four legs, from the ground into the body */
function legs(
  dx: number,
  front: number,
  back: number,
  top: number,
  radius: number,
  colour: THREE.Color,
  hoof: THREE.Color,
  detail: Detail,
) {
  const parts: THREE.BufferGeometry[] = [];
  const segments = detail ? 7 : 4;
  for (const x of [-dx, dx])
    for (const z of [front, back]) {
      parts.push(
        part(
          limb(
            v3(x, 0.06, z),
            v3(x * 0.95, top, z * 0.96),
            radius,
            radius * 1.15,
            segments,
          ),
          colour,
        ),
        part(
          new THREE.CylinderGeometry(
            radius * 1.05,
            radius * 1.15,
            0.08,
            segments,
          ).translate(x, 0.04, z),
          hoof,
        ),
      );
    }
  return parts;
}

// --- Sheep, goat, cow -------------------------------------------------------

/**
 * A sheep: a cloud of fleece on four dark legs, a dark face (or a pale one,
 * the merino) with its ears out to the sides. Head and neck graze.
 */
function sheep(variant: number, detail: Detail) {
  const random = rng(1100 + variant);
  const merino = variant === 1;
  const wool = merino
    ? [srgb(0xcdbfa2), srgb(0xfdf8ec)]
    : [srgb(0xbfb196), srgb(0xf6efde)];
  const face = merino ? srgb(0xe2d2bb) : srgb(0x332d29);
  const head: Anim = [MOTION.graze, 0, 0.66, 0.34];
  const fleece: THREE.BufferGeometry[] = [];
  const main = lump(0.4, detail ? 2 : 1, 0.12, random() * 9);
  main.scale(0.98, 0.86, 1.4).translate(0, 0.62, -0.04);
  fleece.push(main);
  // Curls: small lumps over the back and the flanks
  for (let i = 0; i < (detail ? 12 : 5); i += 1) {
    const a = random() * Math.PI * 2;
    const along = (random() - 0.5) * 0.9;
    const curl = lump(
      0.13 + random() * 0.06,
      detail ? 1 : 0,
      0.2,
      random() * 9,
    );
    curl.translate(
      Math.cos(a) * 0.32,
      0.66 + Math.abs(Math.sin(a)) * 0.2,
      along * 0.55,
    );
    fleece.push(curl);
  }
  // The rump's little tail
  const tail = lump(0.09, 0, 0.2, 3);
  tail.scale(1, 1.3, 1).translate(0, 0.66, -0.6);
  fleece.push(tail);
  const parts = [
    part(
      shade(merge(fleece), wool[0], wool[1], { random, jitter: 0.06 }),
      null,
    ),
  ];
  parts.push(
    ...legs(
      0.15,
      0.3,
      -0.36,
      0.42,
      0.042,
      face.clone().multiplyScalar(0.85),
      srgb(0x231f1c),
      detail,
    ),
  );
  // The neck: fleece reaching forward, moving with the head
  const neck = lump(0.17, detail ? 1 : 0, 0.15, random() * 9);
  neck.scale(0.85, 0.95, 1.15).translate(0, 0.72, 0.42);
  parts.push(
    part(shade(neck, wool[0], wool[1], { random, jitter: 0.05 }), null, head),
  );
  // The head: long, nose down, with a cap of wool
  const skull = lump(0.11, detail ? 1 : 0, 0.06, 5);
  skull.scale(0.95, 1.1, 1.75).rotateX(0.55).translate(0, 0.76, 0.62);
  parts.push(part(skull, face, head));
  const cap = lump(0.1, detail ? 1 : 0, 0.2, 7);
  cap.scale(1.1, 0.8, 1.1).translate(0, 0.87, 0.55);
  parts.push(part(shade(cap, wool[0], wool[1], { random }), null, head));
  for (const side of [-1, 1])
    parts.push(
      part(
        ball(0.06, side * 0.14, 0.81, 0.57, 6, v3(1.7, 0.4, 0.8), side * -0.35),
        face.clone().multiplyScalar(0.9),
        head,
      ),
    );
  parts.push(...eyes(0.085, 0.8, 0.66, 0.024, head, detail));
  parts.push(part(ball(0.022, 0, 0.66, 0.78, 6), srgb(0x1b1a1c), head));
  return merge(parts);
}

/** A goat: lean, brown and white, small swept-back horns and a beard */
function goat(detail: Detail) {
  const brown = srgb(0x7b5134);
  const white = srgb(0xf0e6d4);
  const coat = (x: number, y: number, z: number) =>
    noise3(x * 3 + 4, y * 3, z * 2.2) > 0.18 ? white : brown;
  const head: Anim = [MOTION.graze, 0, 0.74, 0.36];
  const body = lump(0.3, detail ? 2 : 1, 0.08, 2);
  body.scale(0.8, 0.9, 1.65).translate(0, 0.62, -0.02);
  const parts = [part(paintBy(body, coat, 0.3, 0.9), null)];
  parts.push(
    ...legs(0.12, 0.3, -0.34, 0.48, 0.035, brown, srgb(0x2a221c), detail),
  );
  // Tail flicked up
  parts.push(
    part(limb(v3(0, 0.78, -0.48), v3(0, 0.92, -0.56), 0.035, 0.015, 5), brown),
  );
  const neck = limb(
    v3(0, 0.7, 0.32),
    v3(0, 0.92, 0.52),
    0.12,
    0.09,
    detail ? 8 : 5,
  );
  parts.push(part(paintBy(neck, coat, 0.3, 0.9), null, head));
  const skull = lump(0.1, detail ? 1 : 0, 0.05, 4);
  skull.scale(0.85, 1, 1.9).rotateX(0.6).translate(0, 0.93, 0.66);
  parts.push(part(skull, white, head));
  // Horns: short, curving back over the neck
  for (const side of [-1, 1]) {
    parts.push(
      part(
        limb(
          v3(side * 0.05, 1.02, 0.6),
          v3(side * 0.09, 1.16, 0.44),
          0.022,
          0.006,
          5,
          v3(0, 0.05, 0.02),
        ),
        srgb(0x8f826d),
        head,
      ),
      part(
        ball(0.05, side * 0.1, 0.96, 0.6, 6, v3(1.8, 0.45, 0.9), side * -0.35),
        brown,
        head,
      ),
    );
  }
  // The beard under the chin
  parts.push(
    part(
      new THREE.ConeGeometry(0.03, 0.14, 5)
        .rotateX(Math.PI)
        .translate(0, 0.78, 0.74),
      srgb(0xd9ccb6),
      head,
    ),
  );
  parts.push(...eyes(0.07, 0.97, 0.66, 0.02, head, detail));
  return merge(parts);
}

/**
 * A cow of the mountain pastures: a Montbéliarde (red pied, white head) or
 * a Tarine (fawn all over, dark muzzle), a bell on its collar, horns, a
 * tail that swishes at the flies.
 */
function cow(variant: number, detail: Detail) {
  const tarine = variant === 1;
  const red = srgb(0x9a4a2a);
  const white = srgb(0xf4ede0);
  const fawn = srgb(0xb88a5c);
  const coat = (x: number, y: number, z: number) => {
    if (tarine)
      return fawn.clone().lerp(srgb(0x6e5038), Math.max(0, z - 0.6) * 0.5);
    // Red patches over the back and flanks, white belly, legs and head
    if (y < 0.72) return white;
    return noise3(x * 1.6 + 2, y * 1.3, z * 1.2) > -0.12 ? red : white;
  };
  const head: Anim = [MOTION.graze, 0, 1.18, 0.86];
  const tail: Anim = [MOTION.tail, 0, 1.36, -1.1];
  const body = lump(0.5, detail ? 2 : 1, 0.06, 4 + variant);
  body.scale(1.02, 1.04, 2.15).translate(0, 1.0, -0.05);
  const hips = lump(0.38, detail ? 1 : 0, 0.05, 2);
  hips.scale(1.15, 1, 1).translate(0, 1.1, -0.7);
  const parts = [part(paintBy(merge([body, hips]), coat, 0.45, 1.5), null)];
  const legColour = tarine ? fawn.clone().multiplyScalar(0.85) : white;
  parts.push(
    ...legs(0.3, 0.72, -0.74, 0.7, 0.075, legColour, srgb(0x2a2420), detail),
  );
  parts.push(
    part(
      lump(0.15, detail ? 1 : 0, 0.1, 6)
        .scale(1.2, 0.7, 1)
        .translate(0, 0.52, -0.52),
      srgb(0xe7aaa0),
    ),
  );
  // Tail: a cord with a tuft, hinged at the rump
  parts.push(
    part(
      limb(v3(0, 1.36, -1.1), v3(0, 0.66, -1.2), 0.035, 0.025, 5),
      tarine ? fawn : white,
      tail,
    ),
    part(
      lump(0.065, 0, 0.3, 8).scale(1, 1.8, 1).translate(0, 0.6, -1.2),
      srgb(0x2e2420),
      tail,
    ),
  );
  const neck = lump(0.3, detail ? 1 : 0, 0.05, 3);
  neck.scale(0.88, 1, 1.15).translate(0, 1.15, 0.95);
  parts.push(part(paintBy(neck, coat, 0.45, 1.5), null, head));
  const skull = lump(0.2, detail ? 1 : 0, 0.04, 7);
  skull.scale(0.95, 1.05, 1.75).rotateX(0.8).translate(0, 1.1, 1.3);
  parts.push(part(skull, tarine ? fawn : white, head));
  // The muzzle, pale with a dark nose on the Tarine
  parts.push(
    part(
      lump(0.15, detail ? 1 : 0, 0.03, 9)
        .scale(1, 0.85, 0.9)
        .translate(0, 0.86, 1.52),
      tarine ? srgb(0x3b302b) : srgb(0xe9c8b8),
      head,
    ),
  );
  for (const side of [-1, 1]) {
    // Horns: short, curving up and forward, pale with dark tips
    parts.push(
      part(
        limb(
          v3(side * 0.12, 1.34, 1.24),
          v3(side * 0.3, 1.46, 1.28),
          0.035,
          0.012,
          5,
          v3(0, 0.05, 0.03),
        ),
        srgb(0xe8dcc0),
        head,
      ),
      part(
        ball(0.08, side * 0.24, 1.24, 1.2, 6, v3(1.7, 0.5, 0.9), side * -0.3),
        tarine ? fawn : white,
        head,
      ),
    );
  }
  parts.push(...eyes(0.12, 1.22, 1.33, 0.032, head, detail));
  // Collar and bell
  parts.push(
    part(
      new THREE.TorusGeometry(0.26, 0.03, 5, detail ? 18 : 10)
        .scale(1, 1.2, 1)
        .rotateX(Math.PI / 2 - 0.5)
        .translate(0, 1.0, 1.02),
      srgb(0x5a3a26),
      head,
    ),
    part(
      new THREE.CylinderGeometry(0.06, 0.1, 0.17, detail ? 10 : 6).translate(
        0,
        0.72,
        1.14,
      ),
      srgb(0xd8a63a),
      head,
    ),
  );
  return merge(parts);
}

// --- Spectators -------------------------------------------------------------

const SKIN = [0xf1c7a5, 0xd9a47e, 0xa8714f, 0x6e4630].map(srgb);
const HAIR = [0x2b1d14, 0x6b4328, 0xd9b36a, 0x9a9a9a, 0x1a1a1a].map(srgb);
const SHIRTS = [0xe63946, 0x2a9d8f, 0xf4d35e, 0x3a6ea5, 0xf28c28, 0xffffff].map(
  srgb,
);
const TROUSERS = [0x2b3a55, 0x3d3d3d, 0x6b5b45, 0x8a9bb0].map(srgb);

type Pose = 'cheer' | 'flag' | 'clap' | 'wave';

/**
 * A fan at the top of a col: cartoon proportions (a big head), facing the
 * road (+z). Cheering with both arms, waving one, clapping, or swinging a
 * flag on a pole.
 */
function spectator(index: number, detail: Detail) {
  const random = rng(1300 + index);
  const poses: Pose[] = ['cheer', 'flag', 'clap', 'wave', 'flag', 'cheer'];
  const pose = poses[index % poses.length];
  const skin = SKIN[index % SKIN.length];
  const hair = HAIR[Math.floor(random() * HAIR.length)];
  const shirt = SHIRTS[index % SHIRTS.length];
  const trousers = TROUSERS[Math.floor(random() * TROUSERS.length)];
  const shorts = random() < 0.5;
  const segments = detail ? 8 : 5;
  const parts: THREE.BufferGeometry[] = [];
  // Legs and shoes
  for (const side of [-1, 1]) {
    const x = side * 0.1;
    if (shorts)
      parts.push(
        part(limb(v3(x, 0.08, 0), v3(x, 0.5, 0), 0.055, 0.065, segments), skin),
        part(
          limb(v3(x, 0.46, 0), v3(side * 0.09, 0.92, 0), 0.08, 0.09, segments),
          trousers,
        ),
      );
    else
      parts.push(
        part(
          limb(
            v3(x, 0.06, 0),
            v3(side * 0.09, 0.92, 0),
            0.065,
            0.085,
            segments,
          ),
          trousers,
        ),
      );
    parts.push(
      part(
        lump(0.07, 0, 0.05, 2).scale(1, 0.6, 1.7).translate(x, 0.05, 0.05),
        srgb(0x2c2a2e),
      ),
    );
  }
  // The polka-dot jersey of the climbers' prize, on the last cheering fan
  const polka = index === 5;
  const torso = new THREE.CapsuleGeometry(0.18, 0.32, 4, detail ? 12 : 6);
  torso.scale(1, 1, 0.74).translate(0, 1.15, 0);
  parts.push(part(torso, polka ? srgb(0xfbfaf6) : shirt));
  if (polka && detail)
    // Red discs laid on the jersey, in staggered rows
    for (let row = 0; row < 5; row += 1)
      for (let k = 0; k < 7; k += 1) {
        const a = ((k + (row % 2) * 0.5) / 7) * Math.PI * 2;
        const y = 0.93 + row * 0.11;
        const normal = v3(Math.sin(a), 0, Math.cos(a) / 0.74).normalize();
        const disc = new THREE.CylinderGeometry(0.032, 0.032, 0.012, 8);
        disc.applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), normal),
        );
        disc.translate(Math.sin(a) * 0.181, y, Math.cos(a) * 0.181 * 0.74);
        parts.push(part(disc, srgb(0xd8232a)));
      }
  parts.push(
    part(
      new THREE.CylinderGeometry(0.055, 0.06, 0.1, segments).translate(
        0,
        1.5,
        0,
      ),
      skin,
    ),
  );
  // The head: big and round, a nose, eyes, ears, hair or a cap
  parts.push(part(ball(0.155, 0, 1.66, 0, detail ? 16 : 8), skin));
  parts.push(
    part(ball(0.03, 0, 1.64, 0.155, 6), skin.clone().multiplyScalar(0.92)),
  );
  for (const side of [-1, 1])
    parts.push(
      part(ball(0.035, side * 0.152, 1.66, 0, 6, v3(0.6, 1, 1)), skin),
    );
  parts.push(...eyes(0.055, 1.69, 0.13, 0.026, STILL, detail));
  const capped = index === 3 || index === 4;
  if (capped) {
    const cap = new THREE.SphereGeometry(
      0.162,
      detail ? 14 : 8,
      6,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.5,
    );
    cap.translate(0, 1.68, 0);
    parts.push(
      part(cap, SHIRTS[(index + 2) % SHIRTS.length]),
      part(
        new THREE.CylinderGeometry(0.11, 0.11, 0.02, detail ? 12 : 6, 1)
          .scale(1, 1, 1.1)
          .translate(0, 1.69, 0.15),
        SHIRTS[(index + 2) % SHIRTS.length],
      ),
    );
  } else {
    // Hair: a cap of it tilted back, longer at the back for some
    const top = new THREE.SphereGeometry(
      0.165,
      detail ? 14 : 8,
      6,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.52,
    );
    top.rotateX(-0.4).translate(0, 1.67, -0.01);
    parts.push(part(top, hair));
    if (random() < 0.5)
      parts.push(
        part(
          lump(0.12, 0, 0.15, 4).scale(1.2, 1.5, 0.8).translate(0, 1.55, -0.1),
          hair,
        ),
      );
  }
  // Arms: sleeve to the elbow, skin to the hand
  const arm = (
    side: number,
    elbow: THREE.Vector3,
    hand: THREE.Vector3,
    anim: Anim,
  ) => {
    const shoulder = v3(side * 0.21, 1.38, 0);
    parts.push(
      part(limb(shoulder, elbow, 0.06, 0.055, segments), shirt, anim),
      part(limb(elbow, hand, 0.048, 0.042, segments), skin, anim),
      part(ball(0.05, hand.x, hand.y, hand.z, 8), skin, anim),
    );
  };
  for (const side of [-1, 1]) {
    const pivot: Anim = [MOTION.wave, side * 0.21, 1.38, 0];
    if (pose === 'cheer')
      arm(
        side,
        v3(side * 0.34, 1.62, 0.03),
        v3(side * 0.42, 1.92, 0.06),
        pivot,
      );
    else if (pose === 'wave' && side === 1)
      arm(side, v3(side * 0.36, 1.6, 0.04), v3(side * 0.42, 1.9, 0.08), pivot);
    else if (pose === 'clap')
      arm(side, v3(side * 0.27, 1.12, 0.14), v3(side * 0.13, 1.26, 0.36), [
        MOTION.clap,
        side * 0.21,
        1.38,
        0,
      ]);
    else if (pose === 'flag')
      arm(side, v3(side * 0.26, 1.12, 0.16), v3(side * 0.04, 1.2, 0.3), STILL);
    else
      arm(side, v3(side * 0.26, 1.1, 0.02), v3(side * 0.27, 0.84, 0.06), STILL);
  }
  if (pose === 'flag') {
    // The pole swings from the hands; the cloth ripples along it
    const swing: Anim = [MOTION.wave, 0, 1.2, 0.3];
    const cloth: Anim = [MOTION.flag, 0, 1.2, 0.3];
    parts.push(
      part(
        new THREE.CylinderGeometry(0.014, 0.016, 1.7, 5).translate(
          0,
          1.85,
          0.3,
        ),
        srgb(0xc9b18a),
        swing,
      ),
    );
    const flag = new THREE.PlaneGeometry(0.95, 0.62, detail ? 8 : 3, 2);
    flag.translate(0.48, 2.36, 0.3);
    const stripes =
      index === 1
        ? [srgb(0x1f4ea8), srgb(0xffffff), srgb(0xe1342f)]
        : [srgb(0x2a9d4a), srgb(0xffffff), srgb(0xe1342f)];
    parts.push(
      part(
        paintBy(
          flag,
          (x) => stripes[Math.min(2, Math.floor((x / 0.95) * 3))],
          1.6,
          1.8,
        ),
        null,
        cloth,
      ),
    );
  }
  return merge(parts);
}

// --- Gulls ------------------------------------------------------------------

/**
 * A gull: white body and head, a yellow beak, grey wings with black tips,
 * angled at the wrist the way gulls hold them. About 1.3 m across.
 */
function gull(detail: Detail) {
  const white = srgb(0xf7f6f2);
  const grey = srgb(0xaab4bd);
  const tip = srgb(0x26282c);
  const parts = [
    part(lump(0.1, detail ? 1 : 0, 0.05, 3).scale(0.8, 0.75, 2.3), white),
    part(ball(0.07, 0, 0.04, 0.23, detail ? 10 : 6), white),
    part(
      new THREE.ConeGeometry(0.018, 0.09, 5)
        .rotateX(Math.PI / 2)
        .translate(0, 0.03, 0.33),
      srgb(0xf2c230),
    ),
  ];
  if (detail)
    for (const side of [-1, 1])
      parts.push(part(ball(0.012, side * 0.045, 0.06, 0.27, 5), tip));
  // The tail: a flat wedge
  const tail = new THREE.BufferGeometry();
  tail.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [0, 0.02, -0.18, -0.08, 0.01, -0.36, 0.08, 0.01, -0.36],
      3,
    ),
  );
  parts.push(part(tail, white));
  // Wings: inner and outer panels, hinged at the shoulder
  for (const side of [-1, 1]) {
    const wing = new THREE.BufferGeometry();
    const p = [
      [0.04, 0.02, 0.08],
      [0.04, 0.02, -0.1],
      [0.34, 0.07, 0.07],
      [0.34, 0.07, -0.13],
      [0.52, 0.04, 0.0],
      [0.52, 0.04, -0.1],
      [0.66, 0.01, -0.05],
    ].map(([x, y, z]) => [x * side, y, z]);
    const tri = (a: number, b: number, c: number) => [
      ...p[a],
      ...p[b],
      ...p[c],
    ];
    wing.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          ...tri(0, 1, 2),
          ...tri(1, 3, 2),
          ...tri(2, 3, 4),
          ...tri(3, 5, 4),
          ...tri(4, 5, 6),
        ],
        3,
      ),
    );
    wing.computeVertexNormals();
    const colours = new Float32Array(15 * 3);
    for (let v = 0; v < 15; v += 1) {
      const c =
        v >= 12
          ? tip
          : v >= 9 && v % 3 !== 0
            ? grey.clone().lerp(tip, 0.4)
            : grey;
      colours.set([c.r, c.g, c.b], v * 3);
    }
    wing.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    parts.push(part(wing, null, [MOTION.wing, side * 0.04, 0.02, 0]));
  }
  return merge(parts);
}

// --- Material ---------------------------------------------------------------

const MOTION_GLSL = /* glsl */ `
attribute vec4 anim;
#ifdef FAUNA_FLOCK
attribute vec4 flight;
#endif
uniform float uTime;
mat3 faunaRotX(float a) { float c = cos(a); float s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 faunaRotY(float a) { float c = cos(a); float s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 faunaRotZ(float a) { float c = cos(a); float s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
float faunaPhase() {
  #ifdef FAUNA_FLOCK
  return fract(flight.w * 0.159);
  #elif defined(USE_INSTANCING)
  vec2 p = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  #else
  return 0.0;
  #endif
}
// How the moving part turns now, around its pivot
mat3 faunaMotion(float t, float phase) {
  float kind = anim.x;
  float side = sign(anim.y);
  if (kind < 0.5) return mat3(1.0);
  if (kind < 1.5) {
    // Head down to the grass for a while, nibbling, then up to look around
    float c = fract(t / 11.0 + phase);
    float down = smoothstep(0.08, 0.18, c) * (1.0 - smoothstep(0.62, 0.74, c));
    return faunaRotX(down * (1.2 + sin(t * 7.0 + phase * 40.0) * 0.06));
  }
  if (kind < 2.5) {
    float flies = smoothstep(0.2, 0.9, sin(t * 0.37 + phase * 9.0));
    return faunaRotZ(sin(t * 2.3 + phase * 30.0) * 0.45 * (0.2 + flies));
  }
  if (kind < 3.5) return faunaRotZ(sin(t * 5.0 + phase * 20.0 + side * 0.7) * 0.3);
  if (kind < 4.5) return faunaRotY(-side * (0.5 + 0.5 * sin(t * 11.0 + phase * 20.0)) * 0.28);
  if (kind < 5.5) {
    // Flap, then glide with the wings held a little up
    float flapping = smoothstep(-0.2, 0.4, sin(t * 0.45 + phase * 20.0));
    float flap = sin(t * 7.5 + phase * 20.0) * 0.6 * flapping + (1.0 - flapping) * 0.1;
    return faunaRotZ(side * flap);
  }
  return faunaRotZ(sin(t * 3.2 + phase * 20.0) * 0.42);
}
#ifdef FAUNA_FLOCK
// Where a gull of the flock is: circling, rising and falling, banked in
mat3 flockTurn(float t) {
  float a = flight.w + t * flight.z / flight.x;
  return faunaRotY(-a) * faunaRotZ(0.32);
}
vec3 flockPlace(float t) {
  float a = flight.w + t * flight.z / flight.x;
  return vec3(cos(a) * flight.x, flight.y + sin(t * 0.35 + flight.w * 3.0) * 2.5, sin(a) * flight.x);
}
#endif
`;

/** The vertex moved: the part turned around its pivot, the flag rippling */
const MOVE_VERTEX = /* glsl */ `
{
  vec3 local = transformed;
  if (anim.x > 5.5) {
    float d = max(0.0, local.x - anim.y);
    local.z += sin(d * 5.0 - uTime * 9.0 + faunaPhase() * 20.0) * 0.07 * d;
  }
  transformed = faunaR * (local - anim.yzw) + anim.yzw;
  #ifdef FAUNA_FLOCK
  transformed = flockTurn(uTime) * transformed + flockPlace(uTime);
  #endif
}`;

function inject(
  shader: THREE.WebGLProgramParametersWithUniforms,
  normals: boolean,
) {
  shader.uniforms.uTime = islandUniforms.uTime;
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    `#include <common>\n${MOTION_GLSL}`,
  );
  if (normals)
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
mat3 faunaR = faunaMotion(uTime, faunaPhase());
objectNormal = faunaR * objectNormal;
#ifdef FAUNA_FLOCK
objectNormal = flockTurn(uTime) * objectNormal;
#endif`,
    );
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
${normals ? '' : 'mat3 faunaR = faunaMotion(uTime, faunaPhase());'}
${MOVE_VERTEX}`,
  );
}

/**
 * The animals' and people's material: lit like the rest of the island (a
 * little glow so nothing goes black, a soft rim on the silhouette), moving
 * in the vertex shader. Its shadow-casting twin moves the same way, so a
 * grazing sheep's shadow grazes too: set `customDepthMaterial` to
 * `material.userData.depth` on meshes that cast shadows.
 */
export function faunaMaterial(
  options: { flock?: boolean } = {},
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
    metalness: 0,
    // Wings and flags are single faces
    side: THREE.DoubleSide,
  });
  const defines = options.flock ? { FAUNA_FLOCK: '' } : {};
  material.defines = defines;
  material.onBeforeCompile = (shader) => {
    inject(shader, true);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
{
  totalEmissiveRadiance += diffuseColor.rgb * 0.1;
  float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * rim * 0.4;
}`,
    );
  };
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  depth.defines = { ...defines };
  depth.onBeforeCompile = (shader) => inject(shader, false);
  material.userData.depth = depth;
  return material;
}

// --- The set ----------------------------------------------------------------

const BUILDERS: Record<string, (detail: Detail) => THREE.BufferGeometry> = {
  Sheep_0: (d) => sheep(0, d),
  Sheep_1: (d) => sheep(1, d),
  Goat_0: (d) => goat(d),
  Cow_0: (d) => cow(0, d),
  Cow_1: (d) => cow(1, d),
  ...Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      `Spectator_${i}`,
      (d: Detail) => spectator(i, d),
    ]),
  ),
  Seagull: (d) => gull(d),
};

/** The names, by kind, as the island places them */
export const FAUNA = {
  sheep: ['Sheep_0', 'Sheep_1'],
  goat: ['Goat_0'],
  cow: ['Cow_0', 'Cow_1'],
  spectator: Array.from({ length: 6 }, (_, i) => `Spectator_${i}`),
};

/** One model's geometry: detail 2 up close, 0 for the distance */
export function faunaGeometry(name: string, detail: Detail = 2) {
  return BUILDERS[name](detail);
}

/**
 * The animals and spectators as a nature set for the scatter layers: the
 * full model up close, the coarse one beyond (also used far away: at a
 * few hundred metres a sheep is a few pixels).
 */
export function faunaSet(): NatureSet {
  const material = faunaMaterial();
  const set: NatureSet = new Map();
  for (const name of Object.keys(BUILDERS)) {
    if (name === 'Seagull') continue;
    const mid = [{ geometry: faunaGeometry(name, 0), material }];
    set.set(name, {
      name,
      near: [{ geometry: faunaGeometry(name, 2), material }],
      mid,
      far: mid,
    });
  }
  return set;
}

/**
 * A flock of gulls circling over a point, entirely on the GPU: each bird's
 * circle (radius, height, speed, phase) is an instance attribute, and the
 * shader flies it. Nothing to update per frame.
 */
export function gullFlock(
  centre: THREE.Vector3,
  radius: number,
  count: number,
  seed = 1,
): THREE.InstancedMesh {
  const random: Random = rng(1400 + seed);
  const geometry = faunaGeometry('Seagull', 2);
  const flight = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1)
    flight.set(
      [
        radius * (0.35 + random() * 0.65),
        (random() - 0.4) * 10,
        6 + random() * 3,
        random() * Math.PI * 2,
      ],
      i * 4,
    );
  geometry.setAttribute(
    'flight',
    new THREE.InstancedBufferAttribute(flight, 4),
  );
  geometry.boundingBox = new THREE.Box3(
    new THREE.Vector3(-radius - 1, -6, -radius - 1),
    new THREE.Vector3(radius + 1, 9, radius + 1),
  );
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(
    new THREE.Sphere(),
  );
  const mesh = new THREE.InstancedMesh(
    geometry,
    faunaMaterial({ flock: true }),
    count,
  );
  const matrix = new THREE.Matrix4().makeTranslation(
    centre.x,
    centre.y,
    centre.z,
  );
  for (let i = 0; i < count; i += 1) mesh.setMatrixAt(i, matrix);
  // The birds are placed by the shader: bounds that hold their whole flight,
  // so the flock is culled (and framed) like any other mesh
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  mesh.customDepthMaterial = mesh.material.userData.depth as THREE.Material;
  mesh.name = 'gulls';
  return mesh;
}

/** Every animal and person, by name, as the catalogue shows them */
export const FAUNA_MODELS: Record<
  string,
  { family: string; build: () => THREE.Object3D; far?: () => THREE.Object3D }
> = {
  ...Object.fromEntries(
    Object.keys(BUILDERS).map((name) => [
      name,
      {
        family: 'fauna',
        build: () => {
          const material = faunaMaterial();
          const mesh = new THREE.Mesh(faunaGeometry(name, 2), material);
          mesh.customDepthMaterial = material.userData.depth as THREE.Material;
          return mesh;
        },
        far:
          name === 'Seagull'
            ? undefined
            : () => new THREE.Mesh(faunaGeometry(name, 0), faunaMaterial()),
      },
    ]),
  ),
  GullFlock: {
    family: 'fauna',
    build: () => gullFlock(new THREE.Vector3(0, 6, 0), 6, 8),
  },
};
