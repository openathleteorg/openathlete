import * as THREE from 'three';

import type { Surroundings } from '../../ambience';
import type { RemoteRider } from '../../net/world-net';
import { type Pace, breath, pacer } from '../../pace';
import type { RiderLook } from '../../rider/look';
import { smoothstep } from '../../scene/random';
import { warmScene } from '../../scene/warm';
import { WorldRider } from '../../scene/world-rider';
import type { RiderView, WorldView } from '../../scene/world-view';
import type { IslandData } from '../island-data';
import { NODES } from '../plan';
import { ISLAND_HALF_SIZE } from '../relief';
import { poseOnRoute } from '../route-follower';
import type { IslandRoute } from '../routes';
import { GROUND_TILE, scatterGroundTile } from '../scatter';
import { sprintMarks } from '../segments';
import { inIslandAir, installAtmosphere } from './atmosphere';
import { FAN_MODELS, fanSet } from './fans';
import { FAUNA, faunaSet, gullFlock } from './fauna';
import { GrassField } from './grass-field';
import { KIT, type NatureSet } from './kit';
import { lodEye, lodReach } from './lod-fade';
import { NearShadow } from './near-shadow';
import { Pack, TAG_LAYER } from './pack';
import { PostProcessing } from './post';
import { ROAD_LIFT, roadMeshes } from './road-mesh';
import {
  GrassLayer,
  HOUSE_BANDS,
  LIFE_BANDS,
  ORCHARD_BANDS,
  PEOPLE_BANDS,
  PROP_BANDS,
  ROW_BANDS,
  SCENERY_BANDS,
  ScatterLayer,
  type Sight,
  UNDERGROWTH_BANDS,
} from './scatter-layers';
import { islandUniforms } from './shared';
import { SKY, skyDome, tintSky } from './sky';
import { SkyEnvironment } from './sky-environment';
import { Smoothness } from './smoothness';
import { offNode } from './structures';
import {
  bridgeMeshes,
  buildStructures,
  buildingSet,
  farmPropSet,
  pavementMesh,
  polePlacements,
  propSet,
  roadsideMeshes,
  signObjects,
  squareMeshes,
  wallMeshes,
} from './structures';
import { TerrainLod } from './terrain-mesh';
import { lakeMesh, streamMesh, waterMesh } from './water';
import { WorkoutGates } from './workout-gates';

const GRASS_MODELS = [
  ...KIT.tuft,
  ...KIT.meadow,
  ...KIT.flowers,
  ...KIT.reeds,
  ...KIT.shrub,
];

/** The most a rider leans into a bend, rad: about 30° */
const MAX_LEAN = 0.52;

/** Half the side of the box the sun's shadows are drawn in, m */
const SHADOW_HALF = 170;

export interface RenderOptions {
  shadows: boolean;
  grass: boolean;
  scenery: boolean;
  fog: boolean;
  /** Bloom and grade */
  post: boolean;
  /** Device pixels per CSS pixel, capped */
  pixelRatio: number;
  /** How many other riders share the road */
  riders: number;
  /** How far the trees, the houses and the people are drawn: 1 as designed */
  reach: number;
}

/** What each step of relief takes off the resolution and the reach */
const RELIEF = { pixels: 0.15, reach: 0.1 };
const MOST_RELIEF = 5;
/** Never fewer device pixels per CSS pixel: the road stays readable */
const LEAST_PIXELS = 0.6;
const LEAST_REACH = 0.5;

/**
 * The island, lit and drawn: physically based lighting with ACES tone
 * mapping, a warm sun with soft shadows that follow the camera, a sky-blue
 * fill, haze that matches the horizon. Everything heavy is instanced or
 * merged; nothing is post-processed.
 */
export class IslandRenderer implements WorldView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 20000);
  readonly rider: WorldRider;
  /** The other riders on the road */
  private readonly pack: Pack;
  /** The session's gates, the rider's own */
  private readonly gates: WorkoutGates;
  /** The grass carpet around the camera */
  private field!: GrassField;
  private readonly sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
  private readonly fill = new THREE.HemisphereLight(0xd6ecff, 0x56663a, 1.15);
  // A light haze, thicker low down: the far ranges blue in it, and the
  // far crowns, hazed out, stop at 2.4 km (see scatter-layers.ts)
  private readonly fog = new THREE.FogExp2(SKY.horizon.getHex(), 0.00026);
  private scenery: ScatterLayer | null = null;
  /** The farmland's trees and rows, and its bales */
  private readonly farm: ScatterLayer[] = [];
  private houses!: ScatterLayer;
  private terrain!: TerrainLod;
  private post!: PostProcessing;
  private skyEnvironment: SkyEnvironment | null = null;
  /** The riders' own shadows */
  private readonly nearShadow = new NearShadow();
  private grass: GrassLayer | null = null;
  private routeLine: THREE.Mesh | null = null;
  /** Disposed of: what was still under way stops */
  private gone = false;
  private readonly sunOffset = new THREE.Vector3();
  private route: IslandRoute | null = null;
  private orbit = 0;
  /** The rider's eased heading, lean and pitch, rad */
  private riderHeading: number | null = null;
  private riderRoute: IslandRoute | null = null;
  private riderLean = 0;
  private riderPitch = 0;
  private cameraPlaced = false;
  private readonly look = new THREE.Vector3();
  private readonly facing = new THREE.Vector3();
  /** The chase camera's place and aim, from the rider */
  private readonly cameraBack = new THREE.Vector3();
  private readonly cameraAim = new THREE.Vector3();
  fps = 0;
  private options: RenderOptions = {
    shadows: true,
    grass: true,
    scenery: true,
    fog: true,
    post: true,
    pixelRatio: 1.5,
    riders: 10,
    reach: 1,
  };
  private readonly size = new THREE.Vector2(1, 1);
  /** Relieves the picture where the device cannot follow */
  private readonly smoothness = new Smoothness(MOST_RELIEF);
  private readonly sight: Sight = { x: 0, z: 0, dx: 1, dz: 0, half: Math.PI };
  private drawn = 0;

  /**
   * The island's renderer, built in short turns: a few seconds of work
   * during which the loading screen goes on (its bar, its words)
   */
  static async create(
    canvas: HTMLCanvasElement,
    island: IslandData,
    nature: NatureSet | null,
    look: RiderLook,
    options: Partial<RenderOptions> = {},
  ) {
    const renderer = new IslandRenderer(canvas, island, look, options);
    try {
      await renderer.build(nature, pacer());
    } catch (error) {
      renderer.dispose();
      throw error;
    }
    renderer.setOptions(options);
    return renderer;
  }

  private constructor(
    canvas: HTMLCanvasElement,
    private readonly island: IslandData,
    look: RiderLook,
    options: Partial<RenderOptions>,
  ) {
    this.camera.layers.enable(TAG_LAYER);
    // The riders are in the island's air, and cast their shadows in a
    // map of their own (see near-shadow.ts), never in the sun's large one
    const inAir = (mesh: THREE.Mesh) => {
      mesh.castShadow = false;
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      materials.forEach(inIslandAir);
      this.reflectSky(mesh);
    };
    // Looked at in the hub first; the lighter one is taken for the ride
    this.rider = new WorldRider(look, 'high', inAir);
    this.pack = new Pack(
      island.seed,
      (x, z, fallback) => this.roadSurface(x, z, fallback),
      inAir,
    );
    this.gates = new WorkoutGates((x, z, fallback) =>
      this.roadSurface(x, z, fallback),
    );
    this.scene.add(this.gates.object);
    // The clouds and the haze, in every material's shader
    installAtmosphere();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // The post-processing smooths its own target: twice is for nothing
      antialias: options.post === false,
      powerPreference: 'high-performance',
    });
    // Reading a program's log back waits for its link, the page held
    // meanwhile: for development only
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Counted over the whole frame, every pass of the post-processing included
    this.renderer.info.autoReset = false;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene.background = SKY.horizon.clone();
    this.fog.color.copy(SKY.horizon);
    this.scene.fog = this.fog;
    this.scene.add(this.fill, this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const shadow = this.sun.shadow.camera;
    shadow.left = -SHADOW_HALF;
    shadow.right = SHADOW_HALF;
    shadow.top = SHADOW_HALF;
    shadow.bottom = -SHADOW_HALF;
    shadow.near = 1;
    shadow.far = 900;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.5;
    // Soft edges, as from a sun of real size
    this.sun.shadow.radius = 3;
    this.setSun(0.75, 0.62);
  }

  /** Everything in the scene, a piece at a time */
  private async build(nature: NatureSet | null, pace: Pace) {
    const { island } = this;
    this.post = new PostProcessing(this.renderer, this.scene, this.camera);
    this.scene.add(skyDome(16000));
    // Far instances settle onto the coarse ground with the terrain
    const settle = (x: number, z: number) =>
      island.ground.macro(x, z) - island.ground.height(x, z);
    await breath();
    this.terrain = await TerrainLod.create(island.ground, island.land, pace);
    this.scene.add(this.terrain.object);
    await breath();
    this.scene.add(waterMesh(island.ground.relief, ISLAND_HALF_SIZE * 5));
    await breath();
    this.scene.add(lakeMesh(island.ground.relief));
    await breath();
    this.scene.add(streamMesh(island.streams, island.ground));
    await breath();
    this.scene.add(roadMeshes(island.roads, island.ground));
    await breath();
    const buildings = buildingSet();
    await breath();
    this.houses = new ScatterLayer(
      buildings,
      island.villages.buildings,
      HOUSE_BANDS,
      settle,
    );
    this.scene.add(this.houses.object);
    await breath();
    const props = propSet();
    await breath();
    this.farm.push(
      new ScatterLayer(
        props,
        [
          ...island.villages.props,
          ...island.roadside.props,
          ...polePlacements(island.roadside.lines),
        ],
        PROP_BANDS,
        settle,
      ),
    );
    await breath();
    this.scene.add(
      await buildStructures(
        island.ground,
        island.roads,
        island.nodeAt,
        sprintMarks(island.roads, island.routes),
        pace,
      ),
    );
    await breath();
    this.scene.add(squareMeshes(island.villages.squares));
    await breath();
    this.scene.add(pavementMesh(island.villages.pavements));
    await breath();
    this.scene.add(signObjects(island.villages.signs));
    await breath();
    this.scene.add(await bridgeMeshes(island.crossings, island.roads, pace));
    await breath();
    this.scene.add(roadsideMeshes(island.roadside));
    await breath();
    this.scene.add(this.rider.object, this.pack.object);
    this.field = new GrassField(island.ground, island.land);
    this.scene.add(this.field.object);
    await breath();

    this.scene.add(
      await wallMeshes(
        [...island.farmland.walls, ...island.villages.walls],
        pace,
      ),
    );
    await breath();
    this.farm.push(
      new ScatterLayer(farmPropSet(), island.farmland.bales, ROW_BANDS, settle),
      ...(await this.lifeLayers(settle, pace)),
    );
    await breath();
    // Gulls over the harbour and the lighthouse's cape
    for (const node of NODES) {
      if (
        node.place !== 'harbour' &&
        node.place !== 'lighthouse' &&
        node.place !== 'cove'
      )
        continue;
      const [x, z] = island.nodeAt(node);
      const shore = island.ground.nearestShore(x, z) ?? { x, z, dx: 0, dz: 1 };
      const flock = gullFlock(
        new THREE.Vector3(
          shore.x + shore.dx * 60,
          Math.max(0, island.ground.height(x, z)) * 0.6 + 22,
          shore.z + shore.dz * 60,
        ),
        80,
        node.place === 'harbour' ? 16 : 9,
        Math.abs(Math.round(node.at[0])),
      );
      flock.castShadow = false;
      this.scene.add(flock);
    }
    if (nature) {
      // The undergrowth (bushes, shrubs, stones) on its own bands: a few
      // metres across, it is lost in the distance long before the trees
      const small = (model: string) => /^(Bush|Shrub|Rock)/.test(model);
      this.scenery = new ScatterLayer(
        nature,
        island.scenery.filter((p) => !small(p.model)),
        SCENERY_BANDS,
        settle,
      );
      this.scene.add(this.scenery.object);
      await breath();
      this.farm.push(
        new ScatterLayer(
          nature,
          island.scenery.filter((p) => small(p.model)),
          UNDERGROWTH_BANDS,
          settle,
        ),
      );
      await breath();
      this.farm.push(
        new ScatterLayer(nature, island.farmland.trees, ORCHARD_BANDS, settle),
      );
      await breath();
      this.farm.push(
        new ScatterLayer(nature, island.farmland.rows, ROW_BANDS, settle),
      );
      await breath();
      this.grass = new GrassLayer(nature, GRASS_MODELS, GROUND_TILE, (tx, tz) =>
        scatterGroundTile(island.ground, island.land, island.seed, tx, tz),
      );
      this.scene.add(this.grass.object);
    }
    for (const layer of this.farm) this.scene.add(layer.object);
  }

  /** The sky in a rider's glossy materials (see sky-environment.ts) */
  private reflectSky(object: THREE.Object3D) {
    const sky = this.skyEnvironment?.texture ?? null;
    if (!sky) return;
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];
      for (const material of materials) {
        if (!(material instanceof THREE.MeshStandardMaterial)) continue;
        if (!material.envMap) material.needsUpdate = true;
        material.envMap = sky;
        material.envMapIntensity = 1;
      }
    });
  }

  /** Sun direction from its azimuth (rad, from the north, clockwise) and elevation (rad) */
  setSun(azimuth: number, elevation: number) {
    const direction = new THREE.Vector3(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation),
    );
    islandUniforms.uSunDirection.value.copy(direction);
    this.sunOffset.copy(direction).multiplyScalar(400);
    tintSky(elevation);
    this.fog.color.copy(SKY.horizon);
    (this.scene.background as THREE.Color | null)?.copy?.(SKY.horizon);
    // The fill follows the sky: warmer and dimmer at golden hour
    this.fill.color.copy(SKY.zenith).lerp(new THREE.Color(0xffffff), 0.55);
    // Low sun: warmer and dimmer, longer shadows
    const low = 1 - Math.min(1, Math.max(0, (elevation - 0.06) / 0.6));
    this.sun.color.setHSL(
      0.085 - low * 0.03,
      0.55 + low * 0.4,
      0.93 - low * 0.2,
    );
    this.sun.intensity = 2.5 - low * 0.7;
    // The riders reflect this sky
    this.skyEnvironment ??= new SkyEnvironment(this.renderer);
    this.skyEnvironment.update(direction);
    this.reflectSky(this.rider.object);
    this.reflectSky(this.pack.object);
  }

  setOptions(change: Partial<RenderOptions>) {
    this.options = { ...this.options, ...change };
    this.sun.castShadow = this.options.shadows;
    this.scenery?.setShadows(this.options.shadows);
    for (const layer of this.farm) {
      layer.setShadows(this.options.shadows);
      layer.object.visible = this.options.scenery;
    }
    this.houses.setShadows(this.options.shadows);
    if (this.scenery) this.scenery.object.visible = this.options.scenery;
    if (this.grass) this.grass.object.visible = this.options.grass;
    this.field.object.visible = this.options.grass;
    this.scene.fog = this.options.fog ? this.fog : null;
    // Occlusion, bloom and grade, or the scene straight to the screen
    this.post.enabled = this.options.post;
    this.pack.count = this.options.riders;
    this.fit();
  }

  /** The resolution and the reach asked for, less the relief of the moment */
  private fit() {
    const { level } = this.smoothness;
    const asked = Math.min(window.devicePixelRatio, this.options.pixelRatio);
    this.renderer.setPixelRatio(
      Math.max(
        Math.min(asked, LEAST_PIXELS),
        asked * (1 - RELIEF.pixels * level),
      ),
    );
    this.post.setSize(this.size.x, this.size.y);
    lodReach.value = Math.max(
      LEAST_REACH,
      this.options.reach * (1 - RELIEF.reach * level),
    );
  }

  /** Too slow for this device, even with all the relief there is */
  get struggling() {
    return this.smoothness.struggling;
  }

  setSize(width: number, height: number) {
    this.size.set(width, height);
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** A glowing line over the route's road, to see where it goes */
  highlightRoute(route: IslandRoute | null) {
    if (this.routeLine) {
      this.scene.remove(this.routeLine);
      this.routeLine.geometry.dispose();
      (this.routeLine.material as THREE.Material).dispose();
      this.routeLine = null;
    }
    if (!route) return;
    const points = route.points.map(
      (point, i) =>
        new THREE.Vector3(route.xs[i], point.elevationM + 0.25, route.zs[i]),
    );
    const step = Math.max(1, Math.floor(points.length / 4000));
    const curve = new THREE.CatmullRomCurve3(
      points.filter((_, i) => i % step === 0),
    );
    const geometry = new THREE.TubeGeometry(
      curve,
      Math.min(8000, points.length),
      0.35,
      4,
      route.loop,
    );
    const material = new THREE.MeshBasicMaterial({
      color: 0x4cffa9,
      fog: false,
    });
    this.routeLine = new THREE.Mesh(geometry, material);
    this.scene.add(this.routeLine);
  }

  /** The route ridden: where the rider and the cameras go */
  setRoute(route: IslandRoute) {
    this.route = route;
    this.cameraPlaced = false;
    this.riderHeading = null;
  }

  /**
   * Draws a few frames at the route's start, unseen: every shader compiled,
   * the scenery's nearby tiles laid, the textures on the GPU
   */
  async warm(route: IslandRoute) {
    this.setRoute(route);
    // The scene's first picture a piece at a time (see warm.ts), then a
    // few whole frames: the ground near the rider is meshed as they go
    const hidden = this.pack.object.visible;
    await warmScene(
      this.renderer,
      this.scene,
      this.camera,
      () => this.idle(1 / 30, 0),
      () => this.gone,
    );
    this.pack.object.visible = hidden;
    for (let i = 0; i < 4; i += 1) {
      if (this.gone) return;
      this.idle(1 / 30, 0);
      await breath();
    }
  }

  /** Dresses the rider as chosen in the editor */
  setLook(look: RiderLook) {
    this.rider.setLook(look);
  }

  /**
   * The rider on the route, in the right-hand lane. The heading eases after
   * the line instead of snapping to it, the bike leans into the bends as a
   * real one must (tan lean = v² × curvature / g) and pitches with the
   * grade, both eased: nothing jerks, even where two roads meet.
   */
  placeRider(
    distanceM: number,
    speedMs: number,
    dtS: number,
    route: IslandRoute = this.route!,
  ) {
    // A new route starts the rider afresh
    if (route !== this.riderRoute) {
      this.riderRoute = route;
      this.riderHeading = null;
    }
    const pose = poseOnRoute(route, distanceM);
    const ease = (rate: number) => (dtS > 0 ? 1 - Math.exp(-dtS * rate) : 1);
    // The pose is on the riding line, already in the lane (see
    // route-follower.ts): the bike points along it
    // Turned a little the way the player drifts across the road, passing
    const drift = this.pack.playerDrift();
    const travel = pose.heading + Math.atan2(drift, Math.max(1.5, speedMs));
    if (this.riderHeading === null) {
      this.riderHeading = travel;
      this.riderLean = 0;
      this.riderPitch = Math.atan(pose.grade);
    }
    let turn = travel - this.riderHeading;
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    // Barely eased: only what the line's samples leave of a kink
    this.riderHeading += turn * ease(30);
    const lean = Math.max(
      -MAX_LEAN,
      Math.min(
        MAX_LEAN,
        Math.atan((speedMs * speedMs * pose.curvature) / 9.81),
      ),
    );
    this.riderLean += (lean - this.riderLean) * ease(5);
    this.riderPitch += (Math.atan(pose.grade) - this.riderPitch) * ease(4);
    const dx = Math.cos(this.riderHeading);
    const dz = Math.sin(this.riderHeading);
    // Across the riding line by the player's place on the road (see traffic)
    const across = this.pack.playerOffset();
    const x = pose.x - Math.sin(pose.heading) * across;
    const z = pose.z + Math.cos(pose.heading) * across;
    // On the tarmac where the bike is: the road's own height there, not
    // the profile's at the distance ridden (the riding line runs a little
    // ahead or behind it, a few centimetres up or down on a climb)
    const y = this.roadSurface(x, z, pose.y);
    this.rider.object.position.set(x, y, z);
    // Lean about the bike's own length, then pitch, then the heading
    this.rider.object.rotation.set(
      this.riderLean,
      -this.riderHeading,
      this.riderPitch,
      'YZX',
    );
    return { ...pose, x, y: y - ROAD_LIFT, z, dx, dz };
  }

  /** Where the fans stand, x then z, for the crowd's sound */
  private fans: Float32Array | null = null;

  /** The animals, and the people by the road */
  private async lifeLayers(
    settle: (x: number, z: number) => number,
    pace: Pace,
  ) {
    const people = new Set<string>(FAUNA.spectator);
    const animals = this.island.life.filter((p) => !people.has(p.model));
    const fans = this.island.life.filter((p) => people.has(p.model));
    const figure = (x: number, z: number) =>
      FAN_MODELS[
        ((Math.imul(Math.round(x * 10), 73856093) ^
          Math.imul(Math.round(z * 10), 19349663)) >>>
          0) %
          FAN_MODELS.length
      ];
    const fauna = faunaSet();
    await breath();
    const figures = await fanSet(pace);
    await breath();
    return [
      new ScatterLayer(fauna, animals, LIFE_BANDS, settle),
      // The people drawn as the riders are, whole close by, reduced far
      // off (see fans.ts). One body for all (a body takes a second to
      // sculpt): heights vary with the scale
      new ScatterLayer(
        figures,
        fans.map((p) => ({ ...p, model: figure(p.x, p.z) })),
        PEOPLE_BANDS,
        settle,
      ),
    ];
  }

  /** What is around the rider now: fans, a village, woods */
  surroundings(): Surroundings {
    const { x, z } = this.rider.object.position;
    if (!this.fans) {
      const people = this.island.life.filter((p) =>
        FAUNA.spectator.includes(p.model),
      );
      this.fans = new Float32Array(people.length * 2);
      people.forEach((p, i) => this.fans!.set([p.x, p.z], i * 2));
    }
    let near = 0;
    for (let i = 0; i < this.fans.length; i += 2) {
      const dx = this.fans[i] - x;
      const dz = this.fans[i + 1] - z;
      if (dx * dx + dz * dz < 50 * 50) near += 1;
    }
    const land = this.island.land;
    const village = 1 - smoothstep(0.55, 1.1, land.villageReach(x, z));
    return {
      // The villagers count too, but a village has its own sound
      crowd: Math.min(1, near / 30) * (1 - village * 0.7),
      village,
      woods: land.cover(x, z).wood,
    };
  }

  /** The other riders on the road, around the player at this distance */
  ridePack(
    dtS: number,
    route: IslandRoute,
    distanceM: number,
    speedMs: number,
    others: RemoteRider[] = [],
  ) {
    const look = this.rider.currentLook;
    this.pack.object.visible = true;
    if (look)
      this.pack.update(
        dtS,
        route,
        distanceM,
        speedMs,
        look,
        this.rider.bikeModel,
        others,
        this.camera,
      );
  }

  /** A frame of the ride: the chase camera follows like a motorbike would */
  frame(dtS: number, view: RiderView) {
    if (!this.route) return;
    if (dtS > 0) this.fps += (1 / dtS - this.fps) * 0.05;
    if (this.smoothness.tick(performance.now())) this.fit();
    // Riding, seen from behind: the lightest rider (see detail.ts)
    this.rider.setDetail('game');
    const pose = this.placeRider(view.distanceM, view.speedMs, dtS);
    this.rider.update(dtS, view.cadenceRpm, view.speedMs, view.grade);
    this.ridePack(dtS, this.route, view.distanceM, view.speedMs, view.others);
    this.gates.update(this.route, view.gates ?? [], view.distanceM, dtS);
    // Close behind and a little above, as a game's chase camera: the rider
    // fills the lower third, the road ahead stays in view
    const desired = new THREE.Vector3(
      pose.x - pose.dx * 3.3,
      pose.y + 1.6,
      pose.z - pose.dz * 3.3,
    );
    // The eye follows the road: up a climb it looks up the slope, down a
    // descent it looks down to the next bend
    const ahead = poseOnRoute(this.route, view.distanceM + 25);
    const lift = Math.max(-2.5, Math.min(3, (ahead.y - pose.y) * 0.35));
    const target = new THREE.Vector3(
      pose.x + pose.dx * 3.5,
      pose.y + 1.0 + lift,
      pose.z + pose.dz * 3.5,
    );
    // Wider as the speed grows: the verges stream past at 60 km/h
    const fov = 62 + Math.min(10, Math.max(0, view.speedMs - 6) * 0.9);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dtS * 1.5));
      this.camera.updateProjectionMatrix();
    }
    // Eased: the camera's place and aim relative to the rider, not in the
    // world. It swings round the bends as a motorbike would, but never
    // drops back as the speed grows: the rider stays the same size
    const at = new THREE.Vector3(pose.x, pose.y, pose.z);
    desired.sub(at);
    target.sub(at);
    if (!this.cameraPlaced) {
      this.cameraBack.copy(desired);
      this.cameraAim.copy(target);
      this.cameraPlaced = true;
    }
    const k = 1 - Math.exp(-dtS * 3.5);
    this.cameraBack.lerp(desired, k);
    this.cameraAim.lerp(target, k);
    this.camera.position.copy(at).add(this.cameraBack);
    this.look.copy(at).add(this.cameraAim);
    this.camera.position.y = Math.max(
      this.camera.position.y,
      this.ground(this.camera.position.x, this.camera.position.z) + 0.9,
    );
    this.camera.lookAt(this.look);
    this.render(dtS, this.rider.object.position);
  }

  /**
   * Where the rider waits before the ride: on the start line, under the
   * start arch on the harbour's seafront, the crowd both sides, in the
   * right-hand lane, facing out of the town
   */
  private startLine() {
    if (this.startPose) return this.startPose;
    const at = offNode(this.island.roads, 'harbour', 37, false);
    if (!at) return null;
    // offNode heads towards the harbour: the riders leave it
    const dx = -at.tx;
    const dz = -at.tz;
    const x = at.x - dz * 1.4;
    const z = at.z + dx * 1.4;
    this.startPose = { x, y: this.roadSurface(x, z, at.y), z, dx, dz };
    return this.startPose;
  }

  private startPose: {
    x: number;
    y: number;
    z: number;
    dx: number;
    dz: number;
  } | null = null;

  /** Before the ride: the rider waits on the start line, the camera circles */
  idle(dtS: number, distanceM: number) {
    if (!this.route) return;
    this.orbit += dtS * 0.1;
    if (this.camera.fov !== 62) {
      this.camera.fov = 62;
      this.camera.updateProjectionMatrix();
    }
    // The hub turns round the rider: seen close, at the high detail, alone
    this.rider.setDetail('high');
    this.pack.object.visible = false;
    const start = this.startLine();
    const pose = start
      ? { ...start, y: start.y - ROAD_LIFT }
      : this.placeRider(distanceM, 0, dtS);
    if (start) {
      this.rider.object.position.set(start.x, start.y, start.z);
      this.rider.object.rotation.set(
        0,
        -Math.atan2(start.dz, start.dx),
        0,
        'YZX',
      );
      // A new ride starts the rider afresh on its route
      this.riderRoute = null;
    }
    this.rider.update(dtS, 0, 0, 0);
    const angle = Math.atan2(pose.dz, pose.dx) + Math.PI + this.orbit;
    this.camera.position.set(
      pose.x + Math.cos(angle) * 5.5,
      pose.y + 1.9,
      pose.z + Math.sin(angle) * 5.5,
    );
    this.camera.position.y = Math.max(
      this.camera.position.y,
      this.ground(this.camera.position.x, this.camera.position.z) + 1.5,
    );
    this.camera.lookAt(pose.x, pose.y + 0.9, pose.z);
    this.cameraPlaced = false;
    this.render(dtS, this.rider.object.position);
  }

  /** The drag left to the player by the riders ahead: 1 riding alone */
  draftFactor() {
    return this.pack.playerDraft();
  }

  /** The top of the tarmac at a point on a road, else `fallback` */
  roadSurface(x: number, z: number, fallback: number) {
    const road =
      (this.island.ground.nearestRoad(x, z)?.height ?? fallback) + ROAD_LIFT;
    // On a junction its own surface, which follows each arm's slope, and
    // lies a centimetre over the roads' ends: the wheels sank into it
    const paved = this.island.ground.pavedAt(x, z, 0);
    return paved === null ? road : Math.max(road, paved + ROAD_LIFT + 0.01);
  }

  ground(x: number, z: number) {
    return this.island.ground.height(x, z);
  }

  /** What the camera sees, for the layers: all round when it looks down */
  private inView(): Sight {
    const { sight, camera } = this;
    camera.getWorldDirection(this.facing);
    const { x, y, z } = this.facing;
    const flat = Math.hypot(x, z);
    sight.x = camera.position.x;
    sight.z = camera.position.z;
    if (Math.abs(y) > 0.5) sight.half = Math.PI;
    else {
      sight.dx = x / flat;
      sight.dz = z / flat;
      const up = Math.tan((camera.fov * Math.PI) / 360);
      sight.half = Math.atan(up * camera.aspect);
    }
    return sight;
  }

  /** Draws a frame; `focus` is what the shadows and the detail centre on */
  render(dtS: number, focus: THREE.Vector3) {
    islandUniforms.uTime.value += dtS;
    islandUniforms.uFocus.value.copy(focus);
    this.sun.position.copy(focus).add(this.sunOffset);
    this.sun.target.position.copy(focus);
    // Shadow texels snapped to the world: no shimmering as the camera moves
    const texel = (2 * SHADOW_HALF) / this.sun.shadow.mapSize.x;
    this.sun.target.position.x = Math.round(focus.x / texel) * texel;
    this.sun.target.position.z = Math.round(focus.z / texel) * texel;
    this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
    this.terrain.update(focus.x, focus.z);
    const sight = this.inView();
    if (this.options.scenery) {
      this.scenery?.update(focus.x, focus.z, sight);
      for (const layer of this.farm) layer.update(focus.x, focus.z, sight);
    }
    this.houses.update(focus.x, focus.z, sight);
    if (this.options.grass) {
      this.grass?.update(focus.x, focus.z);
      this.field.update(this.camera.position.x, this.camera.position.z);
    }
    lodEye.value.copy(this.camera.position);
    this.renderer.info.reset();
    if (this.options.shadows)
      this.nearShadow.render(
        this.renderer,
        this.scene,
        [this.rider.object, this.pack.object],
        focus,
        islandUniforms.uSunDirection.value,
      );
    else this.nearShadow.off();
    // The scenery's shadows, every other frame: it hardly moves, and they
    // take a fifth of the triangles
    this.renderer.shadowMap.autoUpdate = this.drawn % 2 === 0;
    this.drawn += 1;
    this.post.render(this.scene, this.camera);
  }

  stats() {
    const info = this.renderer.info.render;
    return {
      calls: info.calls,
      triangles: info.triangles,
      trees:
        (this.scenery?.drawn() ?? 0) +
        this.farm.reduce((total, layer) => total + layer.drawn(), 0),
      grass: (this.grass?.drawn() ?? 0) + this.field.drawn(),
    };
  }

  dispose() {
    this.gone = true;
    // The rider's other details, out of the scene, go too
    this.rider.dispose();
    this.pack.dispose();
    this.field.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    this.post.dispose();
    this.nearShadow.dispose();
    this.skyEnvironment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
