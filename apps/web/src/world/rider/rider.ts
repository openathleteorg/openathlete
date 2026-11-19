import * as THREE from 'three';

import {
  BONE,
  BONES,
  type Life,
  type Pose,
  type Proportions,
  type Seat,
  frame,
  proportions,
  seat,
  solve,
} from './anatomy';
import { meshBody } from './body';
import { meshHand, meshShoe, mirrorZ, shoeSoleTop } from './extremities';
import { glassesGeometry, helmetGeometry } from './gear';
import { cardGeometry, hairCardMaterial } from './hair';
import { carded, hairCards } from './hair-styles';
import {
  eyeGeometry,
  eyes,
  meshHead,
  meshTagged,
  sculptFacialHair,
  sculptHair,
  sculptHead,
} from './head';
import {
  bodyLengths,
  bodyMaterial,
  eyeMaterial,
  hairMaterial,
  headMaterial,
  helmetMaterial,
  lensMaterial,
  regionMaterial,
  shoeMaterial,
} from './materials';
import type { BikeFit, RiderModel, RiderSpec } from './spec';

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
  geometry: THREE.BufferGeometry;
}

const cache = new Map<string, unknown>();
function cached<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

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
    return { body, rest, restFrames, geometry: meshBody(body, rest) };
  });
}

/** A part sculpted in a bone's own frame, turned into the bone's rest frame */
function inRest(geometry: THREE.BufferGeometry, rest: Pose, bone: number) {
  const g = geometry.clone();
  g.applyQuaternion(frame(rest[bone].dir, rest[bone].side));
  return g;
}

export function buildRider(spec: RiderSpec): RiderModel {
  const { body, rest, restFrames, geometry } = skeletal(spec);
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

  const head = cached(`head|${bodyKey(spec)}|${spec.face}`, () =>
    meshHead(spec.face, k, [neckBase.x, neckBase.y, neckBase.z], body.girth),
  );
  attach(BONE.head, new THREE.Mesh(head, own(headMaterial(spec, k))), 'head');
  const eye = eyes(spec.face, k);
  const eyeShape = cached(`eye|${eye.radius.toFixed(5)}`, () =>
    eyeGeometry(eye.radius),
  );
  const eyeLook = own(eyeMaterial(spec.eyes));
  for (const c of eye.centres) {
    const mesh = attach(BONE.head, new THREE.Mesh(eyeShape, eyeLook), 'eye');
    mesh.position.copy(c);
    // Looking a touch inwards and up: down the road, not at infinity
    mesh.rotation.set(0, Math.sign(c.z) * 0.06, 0.04);
  }

  const headBox = {
    min: [-0.2 * k, -0.16 * k, -0.15 * k] as [number, number, number],
    max: [0.2 * k, 0.26 * k, 0.15 * k] as [number, number, number],
  };
  // Styles drawn with cards (see hair-styles.ts), the others sculpted
  if (carded(spec.hair.style)) {
    const cards = cached(
      `hair-cards|${spec.hair.style}|${spec.helmet.style}|${k.toFixed(3)}`,
      () => cardGeometry(hairCards(spec.hair.style, spec.helmet.style), k),
    );
    const mesh = attach(
      BONE.head,
      new THREE.Mesh(cards, own(hairCardMaterial(spec.hair.colour))),
      'hair',
    );
    // Its cards' shadows would be solid strips: the scalp's paint and
    // the cards' own shading darken it enough
    mesh.castShadow = false;
  }
  const hair = cached(
    `hair|${spec.hair.style}|${spec.helmet.style}|${k.toFixed(3)}`,
    () => {
      if (carded(spec.hair.style)) return null;
      const sculpture = sculptHair(spec.hair.style, spec.helmet.style, k);
      return sculpture
        ? meshTagged(
            sculpture,
            headBox.min,
            headBox.max,
            // Curls' clumps are finer than locks: a finer grid for them;
            // long hair's locks, many and broad, a coarser one
            (spec.hair.style === 'curly'
              ? 0.0037
              : spec.hair.style === 'long'
                ? 0.0048
                : 0.0042) * k,
            1,
            40,
          )
        : null;
    },
  );
  const hairLook = own(hairMaterial(spec.hair.colour));
  if (hair) attach(BONE.head, new THREE.Mesh(hair, hairLook), 'hair');
  const beard = cached(
    `beard|${spec.facialHair}|${spec.face}|${k.toFixed(3)}`,
    () => {
      const sculpture = sculptFacialHair(spec.facialHair, spec.face, k);
      return sculpture
        ? meshTagged(sculpture, headBox.min, headBox.max, 0.0028 * k, 1, 40)
        : null;
    },
  );
  if (beard) attach(BONE.head, new THREE.Mesh(beard, hairLook), 'beard');

  // The face the straps and the glasses are fitted to
  const headField = sculptHead(
    spec.face,
    k,
    [neckBase.x, neckBase.y, neckBase.z],
    body.girth,
  );
  const fitTo = (x: number, y: number, z: number) =>
    headField.distance(x, y, z);
  const helmet = cached(
    `helmet|${spec.helmet.style}|${spec.face}|${bodyKey(spec)}`,
    () => helmetGeometry(spec.helmet.style, k, fitTo),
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

  const glasses = cached(
    `glasses|${spec.glasses.style}|${spec.face}|${bodyKey(spec)}`,
    () => glassesGeometry(spec.glasses.style, spec.face, k, fitTo),
  );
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

  // Hands on the hoods, shoes on the pedals
  const gloved = spec.gloves !== null;
  const hand = cached(`hand|${s.toFixed(3)}|${gloved}`, () =>
    meshHand(s, gloved),
  );
  const handRight = cached(`handR|${s.toFixed(3)}|${gloved}`, () =>
    mirrorZ(hand),
  );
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
  attach(BONE.handL, new THREE.Mesh(inRest(hand, rest, BONE.handL), handLook));
  attach(
    BONE.handR,
    new THREE.Mesh(inRest(handRight, rest, BONE.handR), handLook),
  );

  const shoe = cached(`shoe|${s.toFixed(3)}`, () =>
    meshShoe(s, body.ankleToSpindle),
  );
  const shoeRight = cached(`shoeR|${s.toFixed(3)}`, () => mirrorZ(shoe));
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

  // Posing
  let fit = SCULPT_FIT;
  let place: Seat = seat(body, fit);
  let time = 0;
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
      place = seat(body, fit);
      apply(solve(body, fit, place, 0));
    },
    pose(crank, dtS, effort = 0.3) {
      time += dtS;
      const e = Math.min(1, Math.max(0, effort));
      const life: Life = {
        // Rocking with the pushing leg, more as the effort grows
        roll: Math.sin(crank) * (0.02 + 0.06 * e * e),
        breath:
          0.004 *
          s *
          (0.6 + e) *
          Math.sin(time * Math.PI * 2 * (0.3 + 0.35 * e)),
        // Now and then a glance aside
        look:
          0.22 *
          Math.sin(time * 0.31) *
          Math.pow(Math.max(0, Math.sin(time * 0.13)), 3),
        dig: 0.1 * e,
      };
      apply(solve(body, fit, place, crank, life));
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
