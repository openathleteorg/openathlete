import * as THREE from 'three';

import {
  BONE,
  BONES,
  type GripName,
  type HandMemory,
  type HandMove,
  type Life,
  type Pose,
  type Proportions,
  STANCES,
  type Seat,
  type Stance,
  blendSeat,
  footPitch,
  frame,
  proportions,
  seat,
  solve,
  standing,
} from './anatomy';
import { meshBody } from './body';
import {
  type Budgeted,
  CARDS,
  type Detail,
  EYE_SEGMENTS,
  FINENESS,
  budgetOf,
  reduce,
} from './detail';
import {
  BAR_RADIUS,
  FOREARM,
  HOOD_RADIUS,
  meshHand,
  meshShoe,
  mirrorZ,
  shoeSoleTop,
} from './extremities';
import { facialHairCards } from './facial-hair';
import { glassesGeometry, helmetGeometry } from './gear';
import { cardGeometry, hairCardMaterial, thinCards } from './hair';
import { hairCards } from './hair-styles';
import { eyeGeometry, eyes, meshHead, sculptHead } from './head';
import {
  bodyLengths,
  bodyMaterial,
  eyeMaterial,
  headMaterial,
  helmetMaterial,
  lensMaterial,
  regionMaterial,
  shoeMaterial,
} from './materials';
import { modelCache } from './model-cache';
import type { BikeFit, Posture, RiderModel, RiderSpec } from './spec';

/**
 * The rider: a cartoon cyclist sculpted from signed distance fields and
 * skinned to a skeleton, every piece of kit a choice of the spec.
 *
 * Meshes are expensive (a few hundred milliseconds for a body) and cached
 * by what shapes them: the body by height and build, the head by its face,
 * the hair by its style and the helmet over it. Colours never rebuild
 * anything: they are the materials' uniforms. So the garage can rebuild a
 * rider on every click and only pay for what changed shape.
 */

/** The fit the body is sculpted on: a size M road bike's */
const SCULPT_FIT: BikeFit = {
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

interface Skeletal {
  body: Proportions;
  rest: Pose;
  /** Each bone's rest frame, inverted: posed frame × this = the bone's turn */
  restFrames: THREE.Quaternion[];
  /** The body's source mesh, sculpted when first asked for */
  source: () => THREE.BufferGeometry;
}

const cache = new Map<string, unknown>();
function cached<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/** A mesh, built once per device (see model-cache.ts) */
const kept = (key: string, build: () => THREE.BufferGeometry) =>
  cached(key, () => modelCache.geometry(key, build));

/**
 * A mesh a rider may go without (no helmet, a shaved head): kept all the
 * same, empty, so the answer is not worked out again either
 */
const keptOrNone = (key: string, build: () => THREE.BufferGeometry | null) => {
  const g = kept(key, () => build() ?? new THREE.BufferGeometry());
  return g.getAttribute('position') ? g : null;
};

/** Height and build to a millimetre and a hundredth: nearly equal riders share meshes */
const bodyKey = (spec: RiderSpec) =>
  `${spec.height.toFixed(3)}|${spec.build.toFixed(2)}`;

function skeletal(spec: RiderSpec): Skeletal {
  return cached(`body|${bodyKey(spec)}`, () => {
    const body = proportions(spec.height, spec.build);
    const place = seat(body, SCULPT_FIT);
    // Both feet at the same point of the stroke: a symmetrical sculpture
    const rest = solve(body, SCULPT_FIT, place, 0, undefined, [0.2, 0.2]);
    const restFrames = rest.map((b) => frame(b.dir, b.side).invert());
    let source: THREE.BufferGeometry | null = null;
    return {
      body,
      rest,
      restFrames,
      source: () => (source ??= meshBody(body, rest)),
    };
  });
}

/** A part sculpted in a bone's own frame, turned into the bone's rest frame */
function inRest(geometry: THREE.BufferGeometry, rest: Pose, bone: number) {
  const g = geometry.clone();
  g.applyQuaternion(frame(rest[bone].dir, rest[bone].side));
  return g;
}

export function buildRider(
  spec: RiderSpec,
  detail: Detail = 'high',
): RiderModel {
  const { body, rest, restFrames, source } = skeletal(spec);
  // Each part built at full detail (its source), then reduced to its budget
  // for this detail (see detail.ts)
  const budget = (part: Budgeted, g: THREE.BufferGeometry) =>
    reduce(g, budgetOf(part, detail));
  const geometry = kept(`body|${bodyKey(spec)}|${detail}`, () =>
    budget('body', source()),
  );
  const { s } = body;
  const k = body.head / 0.265;
  const object = new THREE.Group();
  object.name = 'rider';

  // The skeleton: flat, each bone at its joint
  const bones = BONES.map((name, i) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.copy(rest[i].at);
    object.add(bone);
    return bone;
  });
  const inverses = rest.map((b) =>
    new THREE.Matrix4().makeTranslation(-b.at.x, -b.at.y, -b.at.z),
  );
  const skeleton = new THREE.Skeleton(bones, inverses);

  const materials: THREE.Material[] = [];
  const own = <M extends THREE.Material>(m: M) => {
    materials.push(m);
    return m;
  };
  // Parts are named, so the garage can show the head or a piece of gear
  // on its own
  const attach = (bone: number, mesh: THREE.Mesh, name = '') => {
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    bones[bone].add(mesh);
    return mesh;
  };

  // The head, its neck reaching down into the torso
  const neckTop = rest[BONE.head].at;
  const shoulders = rest[BONE.upperL].at
    .clone()
    .add(rest[BONE.upperR].at)
    .multiplyScalar(0.5);
  const neckBase = shoulders
    .clone()
    .addScaledVector(rest[BONE.pelvis].dir, -0.07 * s)
    .sub(neckTop);
  const skin = new THREE.SkinnedMesh(
    geometry,
    own(
      bodyMaterial(
        spec,
        bodyLengths(spec, body, [
          neckTop.clone().add(neckBase),
          neckTop.clone(),
          0.05 * k * body.girth,
        ]),
      ),
    ),
  );
  skin.bind(skeleton, new THREE.Matrix4());
  skin.castShadow = true;
  skin.receiveShadow = true;
  // One rider, always in view where it matters: no bounds to keep up to date
  skin.frustumCulled = false;
  object.add(skin);

  const head = kept(`head|${bodyKey(spec)}|${spec.face}|${detail}`, () =>
    budget(
      'head',
      meshHead(spec.face, k, [neckBase.x, neckBase.y, neckBase.z], body.girth),
    ),
  );
  // Skinned: the head turns and nods on its own bone, but the neck's foot
  // stays with the chest, so it never stands out of the collar when the
  // head and the chest move apart
  if (!head.getAttribute('skinIndex')) {
    const position = head.getAttribute('position');
    const indices = new Uint16Array(position.count * 4);
    const weights = new Float32Array(position.count * 4);
    const l2 = neckBase.lengthSq();
    for (let v = 0; v < position.count; v += 1) {
      const t =
        (position.getX(v) * neckBase.x +
          position.getY(v) * neckBase.y +
          position.getZ(v) * neckBase.z) /
        l2;
      const toChest = THREE.MathUtils.smoothstep(t, 0.25, 0.85);
      indices.set([BONE.head, BONE.chest, 0, 0], v * 4);
      weights.set([1 - toChest, toChest, 0, 0], v * 4);
    }
    head.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    head.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  }
  const headSkin = new THREE.SkinnedMesh(head, own(headMaterial(spec, k)));
  // The head's own frame is the head bone's at rest: bound there
  headSkin.bind(
    skeleton,
    new THREE.Matrix4().makeTranslation(neckTop.x, neckTop.y, neckTop.z),
  );
  headSkin.frustumCulled = false;
  attach(BONE.head, headSkin, 'head');
  const eye = eyes(spec.face, k);
  const eyeShape = cached(`eye|${eye.radius.toFixed(5)}|${detail}`, () =>
    eyeGeometry(eye.radius, EYE_SEGMENTS[detail]),
  );
  const eyeLook = own(eyeMaterial(spec.eyes));
  for (const c of eye.centres) {
    const mesh = attach(BONE.head, new THREE.Mesh(eyeShape, eyeLook), 'eye');
    mesh.position.copy(c);
    // Looking a touch inwards and up: down the road, not at infinity
    mesh.rotation.set(0, Math.sign(c.z) * 0.06, 0.04);
  }

  // Hair and facial hair, as cards (see hair-styles.ts, facial-hair.ts)
  const hair = keptOrNone(
    `hair-cards|${spec.hair.style}|${spec.helmet.style}|${k.toFixed(3)}|${detail}`,
    () => {
      const cards = thinCards(
        hairCards(spec.hair.style, spec.helmet.style),
        CARDS[detail],
      );
      return cards.length ? cardGeometry(cards, k) : null;
    },
  );
  if (hair) {
    const mesh = attach(
      BONE.head,
      new THREE.Mesh(hair, own(hairCardMaterial(spec.hair.colour))),
      'hair',
    );
    // Its cards' shadows would be solid strips: the scalp's paint and
    // the cards' own shading darken it enough
    mesh.castShadow = false;
  }
  // Moustache and beard, as cards (see facial-hair.ts)
  const beard = keptOrNone(
    `beard-cards|${spec.facialHair}|${spec.face}|${k.toFixed(3)}|${detail}`,
    () => {
      const cards = thinCards(
        facialHairCards(spec.facialHair, spec.face),
        CARDS[detail],
      );
      return cards.length ? cardGeometry(cards, k, 9) : null;
    },
  );
  if (beard) {
    const mesh = attach(
      BONE.head,
      new THREE.Mesh(beard, own(hairCardMaterial(spec.hair.colour))),
      'beard',
    );
    mesh.castShadow = false;
  }

  // The face the straps and the glasses are fitted to, sculpted only when
  // one of them has to be made
  let headField: ReturnType<typeof sculptHead> | null = null;
  const fitTo = (x: number, y: number, z: number) =>
    (headField ??= sculptHead(
      spec.face,
      k,
      [neckBase.x, neckBase.y, neckBase.z],
      body.girth,
    )).distance(x, y, z);
  const helmet = keptOrNone(
    `helmet|${spec.helmet.style}|${spec.face}|${bodyKey(spec)}|${detail}`,
    () => {
      const g = helmetGeometry(spec.helmet.style, k, fitTo, FINENESS[detail]);
      return g && budget('helmet', g);
    },
  );
  if (helmet) {
    const colours = [
      spec.helmet.colour,
      spec.helmet.accent,
      0x1c1d22,
      0x16171c,
    ];
    attach(
      BONE.head,
      new THREE.Mesh(
        helmet,
        own(
          helmetMaterial(
            colours,
            spec.helmet.style === 'classic'
              ? {
                  roughness: 0.88,
                  sheen: 0.6,
                  sheenRoughness: 0.6,
                  sheenColor: new THREE.Color(1, 1, 1),
                }
              : { roughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.08 },
            {
              colour: spec.helmet.accent,
              width: (spec.helmet.style === 'classic' ? 0.012 : 0.006) * k,
            },
          ),
        ),
      ),
      'helmet',
    );
  }

  // The frame and the lens are cut together, and kept one by one
  const glassesKey = `${spec.glasses.style}|${spec.face}|${bodyKey(spec)}|${detail}`;
  let cut: ReturnType<typeof glassesGeometry> | undefined;
  const cutGlasses = () =>
    cut !== undefined
      ? cut
      : (cut = glassesGeometry(
          spec.glasses.style,
          spec.face,
          k,
          fitTo,
          FINENESS[detail],
        ));
  const glassesFrame = keptOrNone(`glasses|${glassesKey}`, () => {
    const g = cutGlasses();
    return g && budget('glasses', g.frame);
  });
  const glassesLens = keptOrNone(`glasses-lens|${glassesKey}`, () => {
    const g = cutGlasses();
    return g && budget('glasses', g.lens);
  });
  const glasses =
    glassesFrame && glassesLens
      ? { frame: glassesFrame, lens: glassesLens }
      : null;
  if (glasses) {
    attach(
      BONE.head,
      new THREE.Mesh(
        glasses.frame,
        own(
          new THREE.MeshPhysicalMaterial({
            color: new THREE.Color().setHex(
              spec.glasses.frame,
              THREE.SRGBColorSpace,
            ),
            // Moulded nylon: satin, a soft clearcoat
            roughness: 0.4,
            clearcoat: 0.6,
            clearcoatRoughness: 0.2,
          }),
        ),
      ),
      'glasses',
    );
    attach(
      BONE.head,
      new THREE.Mesh(glasses.lens, own(lensMaterial(spec.glasses.lens))),
      'glasses',
    );
  }

  // Hands, one shape for each way of holding the bar: round the hoods, or
  // round the bar itself (tops and drops); shoes on the pedals
  const gloved = spec.gloves !== null;
  const handShapes = (['hoods', 'bar'] as const).map((kind) => {
    const radius = kind === 'hoods' ? HOOD_RADIUS : BAR_RADIUS;
    const left = kept(`hand|${kind}|${s.toFixed(3)}|${gloved}|${detail}`, () =>
      budget('hand', meshHand(s, gloved, radius)),
    );
    const right = cached(
      `handR|${kind}|${s.toFixed(3)}|${gloved}|${detail}`,
      () => mirrorZ(left),
    );
    return { kind, left, right };
  });
  // Nails: the skin, paler and pinker
  const nailOf = (hex: number) =>
    new THREE.Color()
      .setHex(hex, THREE.SRGBColorSpace)
      .lerp(new THREE.Color(1, 0.86, 0.84), 0.45)
      .getHex(THREE.SRGBColorSpace);
  // Glove, bare fingers, the palm's darker leather, the wrist strap, nails
  const shade = (hex: number, by: number) =>
    new THREE.Color()
      .setHex(hex, THREE.SRGBColorSpace)
      .multiplyScalar(by)
      .getHex(THREE.SRGBColorSpace);
  const gloveColours = spec.gloves
    ? [
        spec.gloves.colour,
        spec.skin,
        shade(spec.gloves.colour, 0.55),
        shade(spec.gloves.colour, 0.75),
        nailOf(spec.skin),
      ]
    : [
        spec.skin,
        spec.skin,
        shade(spec.skin, 0.94),
        spec.skin,
        nailOf(spec.skin),
      ];
  const handLook = own(
    regionMaterial(
      gloveColours,
      // Lycra and synthetic leather: matte, a soft sheen at grazing angles
      {
        roughness: 0.82,
        sheen: 0.35,
        sheenRoughness: 0.8,
        sheenColor: new THREE.Color(0.55, 0.55, 0.55),
      },
      'hand',
    ),
  );
  // Each hand's shapes, the one for what it holds shown. Skinned: the
  // glove's cuff goes with the forearm, the rest with the hand, so the
  // wrist bends between them instead of the cuff standing off the arm
  const forearm = new THREE.Vector3(...FOREARM).normalize();
  const skinnedHand = (
    raw: THREE.BufferGeometry,
    side: 1 | -1,
    hand: number,
    fore: number,
  ) => {
    const g = inRest(raw, rest, hand);
    const position = raw.getAttribute('position');
    const indices = new Uint16Array(position.count * 4);
    const weights = new Float32Array(position.count * 4);
    for (let v = 0; v < position.count; v += 1) {
      // How far up the forearm, from the wrist joint (the origin)
      const t =
        (position.getX(v) * forearm.x +
          position.getY(v) * forearm.y +
          position.getZ(v) * forearm.z * side) /
        s;
      const toFore = THREE.MathUtils.smoothstep(t, -0.004, 0.022);
      indices.set([hand, fore, 0, 0], v * 4);
      weights.set([1 - toFore, toFore, 0, 0], v * 4);
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    const mesh = new THREE.SkinnedMesh(g, handLook);
    const at = rest[hand].at;
    mesh.bind(skeleton, new THREE.Matrix4().makeTranslation(at.x, at.y, at.z));
    mesh.frustumCulled = false;
    return attach(hand, mesh);
  };
  const handMeshes = handShapes.map(({ kind, left, right }) => ({
    kind,
    meshes: [
      skinnedHand(left, 1, BONE.handL, BONE.foreL),
      skinnedHand(right, -1, BONE.handR, BONE.foreR),
    ],
  }));
  const showHand = (i: 0 | 1, grip: GripName) => {
    const kind = grip === 'hoods' ? 'hoods' : 'bar';
    for (const h of handMeshes) h.meshes[i].visible = h.kind === kind;
  };

  const shoe = kept(`shoe|${s.toFixed(3)}|${detail}`, () =>
    budget('shoe', meshShoe(s, body.ankleToSpindle)),
  );
  const shoeRight = cached(`shoeR|${s.toFixed(3)}|${detail}`, () =>
    mirrorZ(shoe),
  );
  const shoeLook = own(
    shoeMaterial(spec, shoeSoleTop(body.ankleToSpindle, s), s),
  );
  // Kept in their own frame (the shader paints from it), turned to the rest's
  for (const [bone, g] of [
    [BONE.footL, shoe],
    [BONE.footR, shoeRight],
  ] as const) {
    const mesh = attach(bone, new THREE.Mesh(g, shoeLook));
    mesh.quaternion.copy(frame(rest[bone].dir, rest[bone].side));
  }

  // Posing. A posture changes the seat (where the hips, shoulders and hands
  // are) and how the body moves; between two, both are blended over a
  // second, eased in and out
  let fit = SCULPT_FIT;
  let posture: Posture = 'hoods';
  let from: Seat = seat(body, fit);
  let to: Seat = from;
  let fromStance: Stance = STANCES.hoods;
  let toStance: Stance = STANCES.hoods;
  let progress = 1;
  let place: Seat = from;
  let stance: Stance = toStance;
  let time = 0;
  const ease = (t: number) => t * t * (3 - 2 * t);
  const memory: HandMemory = new Map();
  const blendStance = (a: Stance, b: Stance, t: number): Stance => ({
    grip: t < 0.5 ? a.grip : b.grip,
    reach: a.reach + (b.reach - a.reach) * t,
    stand: a.stand + (b.stand - a.stand) * t,
    effort: a.effort + (b.effort - a.effort) * t,
    nod: a.nod + (b.nod - a.nod) * t,
  });
  const turn = new THREE.Quaternion();
  const apply = (pose: Pose) => {
    pose.forEach((b, i) => {
      bones[i].position.copy(b.at);
      bones[i].quaternion.copy(
        turn.copy(frame(b.dir, b.side)).multiply(restFrames[i]),
      );
    });
  };
  const model: RiderModel = {
    object,
    mount(next) {
      fit = next;
      from = to = place = seat(body, fit, STANCES[posture]);
      fromStance = toStance = stance = STANCES[posture];
      progress = 1;
      memory.clear();
      showHand(0, place.grip);
      showHand(1, place.grip);
      apply(
        solve(body, fit, place, 0, undefined, undefined, {
          moves: [
            { from: place.grip, to: place.grip, t: 1 },
            { from: place.grip, to: place.grip, t: 1 },
          ],
          memory,
        }),
      );
    },
    setPosture(next, instant = false) {
      if (next === posture && progress >= 1) return;
      posture = next;
      // From wherever it is now, mid-way through a change or not
      from = place;
      fromStance = stance;
      toStance = STANCES[next];
      to = seat(body, fit, toStance);
      progress = instant ? 1 : 0;
      if (instant) {
        place = to;
        stance = toStance;
      }
    },
    pedalPitch(crank) {
      // Out of the saddle the heels come up: the toes point further down
      const tip = -0.12 * stance.stand;
      return [footPitch(crank + Math.PI) + tip, footPitch(crank) + tip];
    },
    pose(crank, dtS, effort = 0.3) {
      time += dtS;
      if (progress < 1) {
        progress = Math.min(1, progress + dtS / 1.6);
        const t = ease(progress);
        place = blendSeat(from, to, t);
        stance = blendStance(fromStance, toStance, t);
      }
      // The hands one after the other: the left while the body starts to
      // move, the right once the left holds again
      const moves: [HandMove, HandMove] = [0, 1].map((i) => ({
        from: from.grip,
        to: to.grip,
        t: Math.min(1, Math.max(0, (progress - (i ? 0.5 : 0.1)) / 0.38)),
      })) as [HandMove, HandMove];
      moves.forEach((m, i) => showHand(i as 0 | 1, m.t < 0.5 ? m.from : m.to));
      // While a hand is off the bar the body leans onto the other arm
      const off = moves.map((m) =>
        m.from === m.to ? 0 : Math.sin(Math.PI * m.t),
      );
      const e = Math.min(1, Math.max(0, Math.max(effort, stance.effort)));
      const up = stance.stand;
      const life: Life = {
        // Rocking with the pushing leg, more as the effort grows, a lot
        // more out of the saddle, the body swinging over the bike
        roll: Math.sin(crank) * (0.02 + 0.06 * e * e + 0.12 * up),
        breath:
          0.004 *
          s *
          (0.6 + e) *
          Math.sin(time * Math.PI * 2 * (0.3 + 0.35 * e)),
        // Now and then a glance aside, never when going flat out
        look:
          0.22 *
          (1 - e * 0.8) *
          Math.sin(time * 0.31) *
          Math.pow(Math.max(0, Math.sin(time * 0.13)), 3),
        dig: 0.1 * e,
        // Twice a turn, with each leg's push: the hips settle (into the
        // saddle, or down onto the pushing leg standing), shift a little
        // towards the pushing side, the opposite hand pulls on the bar
        // and the head nods with it
        bob: -(0.003 + 0.012 * up) * s * (0.6 + e) * Math.cos(2 * crank),
        sway: (0.004 + 0.02 * up) * s * (0.5 + e) * Math.sin(crank),
        pull: (0.005 + 0.01 * up) * s * (0.5 + e) * Math.sin(crank),
        nod: stance.nod + 0.02 * (0.5 + e) * Math.sin(2 * crank + 0.6),
        tip: -0.12 * up,
      };
      life.roll += 0.07 * (off[1] - off[0]);
      life.sway = (life.sway ?? 0) + 0.012 * s * (off[1] - off[0]);
      apply(solve(body, fit, place, crank, life, undefined, { moves, memory }));
    },
    stand(kind) {
      apply(standing(body, kind));
    },
    dispose() {
      // Geometries are cached for the next rider; only the materials go
      for (const m of materials) m.dispose();
      skeleton.dispose();
    },
  };
  model.mount(SCULPT_FIT);
  return model;
}
