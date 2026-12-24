import * as THREE from 'three';

import {
  type GripName,
  type HandMemory,
  type HandMove,
  type Pose,
  STANCES,
  type Seat,
  type Stance,
  between,
  glide,
  proportions,
  seat,
  solve,
  standing,
} from './anatomy';
import {
  type Budgeted,
  type Detail,
  EYE_SEGMENTS,
  FINENESS,
  budgetOf,
  reduce,
} from './detail';
import { meshShoe, mirrorZ, shoeSoleTop } from './extremities';
import { glassesGeometry, helmetGeometry } from './gear';
import { cranium, eyeGeometry, eyes } from './head';
import {
  eyeMaterial,
  helmetMaterial,
  lensMaterial,
  shoeMaterial,
} from './materials';
import { modelCache } from './model-cache';
import { type Stroke, footOf, strokeLife } from './motion';
import {
  type Bind,
  type HairModel,
  bodyGeometry,
  bodyMeta,
  fringeGeometry,
  hairGeometry,
  hairModels,
  hairReady,
  hasHair,
  headDistance,
  headGeometry,
  headMeta,
  sexOf,
  skullCentre,
} from './people';
import {
  bodyMaterial,
  fringeMaterial,
  hairMaterial,
  headMaterial,
} from './people-materials';
import { Rig } from './rig';
import type { BikeFit, Posture, RiderModel, RiderSpec } from './spec';

/**
 * The rider: a body in its kit and a head, modelled and baked ahead of
 * time (see people.ts), moved by a skeleton; the helmet, the glasses and
 * the shoes are built here, fitted to that head and those feet, and kept
 * (see model-cache.ts). Colours never rebuild anything: they are the
 * materials' uniforms.
 *
 * `preparePeople` (part of `prepareDetail`) must have been awaited. The
 * hair alone may come later: each style is a file of its own, read when
 * first worn (see RiderModel.ready).
 */

/** A size M road bike's fit: how a rider sits until mounted on theirs */
const FIRST_FIT: BikeFit = {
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

/**
 * The gear is built round a head of its own, a tenth larger, its origin
 * at the top of the neck: how it is brought onto a modelled one
 */
const GEAR = 0.9;
/** The helmet's own size on each, so its liner clears the skull */
const HELMET = { m: 0.945, f: 0.93 };

/** Sitting down, how long the saddle takes the weight, s */
const SETTLE_S = 0.35;

/** On the way from a posture to another: when what moves does, s */
interface Change {
  seats: [Seat, Seat];
  stances: [Stance, Stance];
  hands: [number, number];
  hips: [number, number];
  total: number;
  clock: number;
}

/**
 * As riders do it: the hands first, then up; back down in the saddle, then
 * the hands. The back follows both (see anatomy's `between`)
 */
function changeOf(a: Stance, b: Stance, seats: [Seat, Seat]): Change {
  const grips = a.grip !== b.grip;
  const up = b.stand > a.stand;
  const down = b.stand < a.stand;
  const hands: [number, number] = grips && down ? [0.75, 1.65] : [0.05, 0.95];
  const hips: [number, number] = grips && up ? [0.7, 1.8] : [0.1, 1.2];
  return {
    seats,
    stances: [a, b],
    hands,
    hips,
    total: Math.max(grips ? hands[1] : 0, hips[1] + (down ? SETTLE_S : 0)),
    clock: 0,
  };
}

export function buildRider(
  spec: RiderSpec,
  detail: Detail = 'high',
): RiderModel {
  const { face } = spec;
  const sex = sexOf(face);
  const meta = bodyMeta(sex);
  const body = proportions(spec.height, sex);
  // The gear and the shoes are built at the reference height: the bones
  // carry the scale
  const reference = proportions(1.78, sex);
  const { s } = body;
  // Each part built at full detail (its source), then reduced to its budget
  // for this detail (see detail.ts)
  const budget = (part: Budgeted, g: THREE.BufferGeometry) =>
    reduce(g, budgetOf(part, detail));
  const object = new THREE.Group();
  object.name = 'rider';
  // Heads vary less than heights do
  const rig = new Rig(meta, headMeta(face), s, Math.pow(s, 0.7));
  object.add(...rig.bones);

  const materials: THREE.Material[] = [];
  const own = <M extends THREE.Material>(m: M) => {
    materials.push(m);
    return m;
  };
  // Parts are named, so the garage can show the head or a piece of gear
  // on its own
  const wear = <M extends THREE.Object3D>(
    to: THREE.Object3D,
    mesh: M,
    name = '',
  ) => {
    mesh.name = name;
    mesh.traverse((child) => {
      child.castShadow = true;
      child.receiveShadow = true;
    });
    to.add(mesh);
    return mesh;
  };

  // The body and the head, skinned to the same bones
  const gloved = spec.gloves !== null;
  const look = bodyMaterial(spec);
  own(look.material);
  const shapes = {
    body: (bind: Bind) => bodyGeometry(sex, gloved, detail, bind),
    head: (bind: Bind) => headGeometry(face, detail, bind),
  };
  const skinned = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    name = '',
  ) => {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(rig.skeleton, new THREE.Matrix4());
    // One rider, always in view where it matters: no bounds to keep up to
    // date
    mesh.frustumCulled = false;
    return wear(object, mesh, name);
  };
  const skin = skinned(shapes.body('bind'), look.material);
  const headSkin = skinned(
    shapes.head('bind'),
    own(headMaterial(spec)),
    'head',
  );

  const { eyes: eyeballs } = headMeta(face);
  const eyeShape = cached(`eye|${face}|${detail}`, () =>
    eyeGeometry(eyeballs[0][3], EYE_SEGMENTS[detail]),
  );
  const eyeLook = own(eyeMaterial(spec.eyes));
  for (const [x, y, z] of eyeballs) {
    const mesh = wear(rig.skull, new THREE.Mesh(eyeShape, eyeLook), 'eye');
    mesh.position.set(x, y, z);
    // Looking a touch inwards and up: down the road, not at infinity
    mesh.rotation.set(0, Math.sign(z) * 0.06, 0.04);
  }
  const fringe = wear(
    rig.skull,
    new THREE.Mesh(
      fringeGeometry(face, detail),
      own(fringeMaterial(spec.hair.colour)),
    ),
    'fringe',
  );
  fringe.castShadow = false;

  // The hair and the beard, as soon as their files are there: without them
  // a rider still rides, the scalp and the stubble are painted under them
  let bind: Bind = 'bind';
  let gone = false;
  const helmeted = spec.helmet.style !== 'none';
  const hair: { model: HairModel; mesh: THREE.Mesh }[] = [];
  const hairOf = (model: HairModel) =>
    hairGeometry(model, face, detail, bind, helmeted);
  const ready = Promise.all(
    hairModels(spec).map(async (model) => {
      const add = () => {
        if (gone) return;
        const mesh = wear(
          rig.skull,
          new THREE.Mesh(
            hairOf(model),
            own(hairMaterial(spec.hair.colour, model)),
          ),
          'hair',
        );
        hair.push({ model, mesh });
      };
      if (hasHair(model, face)) add();
      else await hairReady(model, face).then(add, () => undefined);
    }),
  ).then(() => undefined);

  // The gear, brought from the head it is built round onto this one: the
  // helmet by the skull, the glasses by the eyes
  const onto = (from: THREE.Vector3, to: THREE.Vector3, size: number) => {
    const group = wear(rig.skull, new THREE.Group());
    group.scale.setScalar(size);
    group.position.copy(to).addScaledVector(from, -size);
    let distance: ReturnType<typeof headDistance> | null = null;
    const { x: ox, y: oy, z: oz } = group.position;
    const fit = (x: number, y: number, z: number) =>
      (distance ??= cached(`fit|${face}`, () => headDistance(face)))(
        x * size + ox,
        y * size + oy,
        z * size + oz,
      ) / size;
    return { group, fit };
  };
  const forHelmet = onto(
    new THREE.Vector3(...cranium(1).c),
    // (A little back: the skull is long behind; and never so low on a short
    // forehead that the glasses meet the rim)
    cached(`skull|${face}`, () => {
      const at = skullCentre(face).add(new THREE.Vector3(-0.005, 0.002, 0));
      return at.setY(Math.max(at.y, eyeballs[0][1] + 0.0305));
    }),
    HELMET[sexOf(face)],
  );
  const forGlasses = onto(
    eyes(face, 1).centres[0].setZ(0),
    new THREE.Vector3(eyeballs[0][0], eyeballs[0][1], 0),
    GEAR,
  );
  const helmet = keptOrNone(
    `helmet|${spec.helmet.style}|${face}|${detail}`,
    () => {
      const g = helmetGeometry(
        spec.helmet.style,
        1,
        forHelmet.fit,
        FINENESS[detail],
      );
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
    wear(
      forHelmet.group,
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
              width: spec.helmet.style === 'classic' ? 0.012 : 0.006,
            },
          ),
        ),
      ),
      'helmet',
    );
  }

  // The frame and the lens are cut together, and kept one by one
  const glassesKey = `${spec.glasses.style}|${face}|${detail}`;
  let cut: ReturnType<typeof glassesGeometry> | undefined;
  const cutGlasses = () =>
    cut !== undefined
      ? cut
      : (cut = glassesGeometry(
          spec.glasses.style,
          face,
          1,
          forGlasses.fit,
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
    wear(
      forGlasses.group,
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
    wear(
      forGlasses.group,
      new THREE.Mesh(glasses.lens, own(lensMaterial(spec.glasses.lens))),
      'glasses',
    );
  }

  // The shoes, in the foot's own frame: level, the toes ahead
  const shoe = kept(`shoe|${sex}|${detail}`, () =>
    budget('shoe', meshShoe(1, reference.ankleToSpindle)),
  );
  const shoeRight = cached(`shoeR|${sex}|${detail}`, () => mirrorZ(shoe));
  const shoeLook = own(
    shoeMaterial(spec, shoeSoleTop(reference.ankleToSpindle, 1), 1),
  );
  const shoes = (
    [
      ['footL', shoe],
      ['footR', shoeRight],
    ] as const
  ).map(([bone, g]) => wear(rig.bone(bone), new THREE.Mesh(g, shoeLook)));

  // On the bike and on foot the meshes are bound from two places of their
  // own (see people.ts)
  const takePose = (next: Bind) => {
    rig.use(next);
    for (const [i, side] of (['L', 'R'] as const).entries())
      shoes[i].quaternion.copy(rig.level(`foot${side}`));
    if (next === bind) return;
    bind = next;
    skin.geometry = shapes.body(bind);
    headSkin.geometry = shapes.head(bind);
    for (const { model, mesh } of hair) mesh.geometry = hairOf(model);
  };
  takePose('bind');

  // Posing. A posture changes the seat (where the hips, shoulders and hands
  // are) and how the body moves
  let fit = FIRST_FIT;
  let posture: Posture = 'hoods';
  let place: Seat = seat(body, fit);
  let stance: Stance = STANCES.hoods;
  let change: Change | null = null;
  /** Asked for during a change: taken once it is done */
  let next: Posture | null = null;
  // Each rider somewhere else in their own time: no two breathe together
  const stroke: Stroke = {
    crank: 0,
    effort: 0.3,
    stand: 0,
    turning: 0,
    time: Math.random() * 100,
    breaths: Math.random(),
    s,
  };
  const memory: HandMemory = new Map();
  const apply = (pose: Pose) => rig.apply(pose);
  /** How far each hand is onto the bar, off the hoods */
  const holdBar = (moves: [HandMove, HandMove]) => {
    const bar = (grip: GripName) => (grip === 'hoods' ? 0 : 1);
    look.onBar.fromArray(
      moves.map((m) => THREE.MathUtils.lerp(bar(m.from), bar(m.to), m.t)),
    );
  };
  const settle = () => {
    change = null;
    stance = STANCES[posture];
    place = seat(body, fit, stance);
  };
  const model: RiderModel = {
    object,
    ready,
    mount(to) {
      fit = to;
      settle();
      memory.clear();
      takePose('bind');
      look.bent.value = 1;
      object.rotation.x = 0;
      const held: HandMove = { from: place.grip, to: place.grip, t: 1 };
      holdBar([held, held]);
      apply(
        solve(body, fit, place, 0, undefined, {
          moves: [held, held],
          memory,
        }),
      );
    },
    setPosture(to, instant = false) {
      if (instant) {
        posture = to;
        next = null;
        settle();
      } else if (change) next = to;
      else if (to !== posture) {
        change = changeOf(STANCES[posture], STANCES[to], [
          place,
          seat(body, fit, STANCES[to]),
        ]);
        posture = to;
      }
    },
    pedalPitch(crank) {
      const foot = footOf(stroke);
      return [foot(crank + Math.PI), foot(crank)];
    },
    pose(crank, dtS, effort = 0.3) {
      if (dtS > 0) {
        // Pedalling from about 35 rpm; the legs' stop is felt over a third
        // of a second
        const rate = Math.abs(crank - stroke.crank) / dtS;
        stroke.turning +=
          (Math.min(1, rate / 3.6) - stroke.turning) *
          (1 - Math.exp(-dtS / 0.3));
      }
      stroke.crank = crank;
      stroke.time += dtS;
      let moves = [0, 1].map(() => ({
        from: place.grip,
        to: place.grip,
        t: 1,
      })) as [HandMove, HandMove];
      let dip = 0;
      let sink = 0;
      if (change) {
        const { hands, hips, total, seats, stances } = change;
        const rising = stances[1].stand > stances[0].stand;
        // A rider gets up on a push: the hips wait for a pedal to come
        // over the top
        const over = (crank + Math.PI / 2) % Math.PI;
        const waits =
          rising &&
          change.clock < hips[0] &&
          change.clock + dtS >= hips[0] &&
          stroke.turning > 0.6 &&
          (over < 0.2 || over > 1);
        if (!waits) change.clock += dtS;
        const { clock } = change;
        const at = ([a, b]: [number, number]) =>
          Math.min(1, Math.max(0, (clock - a) / (b - a)));
        // The hands one after the other
        moves = [0, 0.52].map((late) => ({
          from: seats[0].grip,
          to: seats[1].grip,
          t: Math.min(1, Math.max(0, (at(hands) - late) / 0.48)),
        })) as [HandMove, HandMove];
        // Up, then forward over the cranks; back over the saddle, then down
        const u = at(hips);
        const early = glide(u / 0.8);
        const late = glide((u - 0.2) / 0.8);
        const t = glide(u);
        const held = glide((moves[0].t + moves[1].t) / 2);
        const [a, b] = stances;
        const lerp = THREE.MathUtils.lerp;
        const reach = a.grip === b.grip ? t : held;
        place = between(
          body,
          fit,
          seats,
          {
            x: rising ? late : early,
            y: rising ? early : late,
            stand: t,
            reach: lerp(a.reach, b.reach, reach),
          },
          moves,
        );
        stance = {
          grip: b.grip,
          reach: b.reach,
          stand: place.stand,
          effort: lerp(a.effort, b.effort, clock / total),
          nod: lerp(a.nod, b.nod, reach),
        };
        // The weight onto the hands to get up; into the saddle sitting down
        if (rising) dip = 0.09 * Math.sin(Math.PI * Math.min(1, u / 0.7));
        else if (a.stand > b.stand && clock > hips[1])
          sink = Math.sin(Math.PI * Math.min(1, (clock - hips[1]) / SETTLE_S));
        if (clock >= total) {
          settle();
          if (next && next !== posture) {
            const wanted = next;
            next = null;
            model.setPosture(wanted);
          }
        }
      }
      takePose('bind');
      holdBar(moves);
      // While a hand is off the bar the body leans onto the other arm
      const off = moves.map((m) =>
        m.from === m.to ? 0 : Math.sin(Math.PI * glide(m.t)),
      );
      stroke.effort = Math.min(1, Math.max(0, effort, stance.effort));
      stroke.stand = stance.stand;
      stroke.breaths += dtS * (0.3 + 0.4 * stroke.effort);
      const life = strokeLife(stroke);
      life.nod += stance.nod - 0.06 * Math.max(...off);
      life.roll += 0.045 * (off[1] - off[0]);
      life.sway += 0.012 * s * (off[1] - off[0]);
      life.dig += dip;
      life.bob -= 0.008 * s * sink;
      apply(solve(body, fit, place, crank, life, { moves, memory }));
      object.rotation.x = life.lean;
    },
    stand(kind) {
      takePose(kind);
      look.bent.value = 0;
      object.rotation.x = 0;
      apply(standing(body, kind));
    },
    dispose() {
      // Geometries are cached for the next rider; only the materials go
      gone = true;
      for (const m of materials) m.dispose();
      rig.skeleton.dispose();
    },
  };
  model.mount(FIRST_FIT);
  return model;
}
