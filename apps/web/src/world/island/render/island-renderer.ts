import * as THREE from 'three';

import { RiderModel } from '../../scene/rider-model';
import type { IslandData } from '../island-data';
import { ISLAND_HALF_SIZE } from '../relief';
import type { IslandRoute } from '../routes';
import { GROUND_TILE, scatterGroundTile } from '../scatter';
import type { NatureSet } from './kit';
import { PostProcessing } from './post';
import { roadMeshes } from './road-mesh';
import { GrassLayer, SCENERY_BANDS, ScatterLayer } from './scatter-layers';
import { islandUniforms } from './shared';
import { SKY, skyDome } from './sky';
import { buildStructures } from './structures';
import { TerrainLod } from './terrain-mesh';
import { lakeMesh, waterMesh } from './water';

const GRASS_MODELS = [
  'Grass_Common_Short',
  'Grass_Common_Tall',
  'Grass_Wispy_Short',
  'Flower_3_Group',
  'Flower_4_Group',
  'Fern_1',
  'Plant_1',
  'Clover_1',
];

/** Half the side of the box the sun's shadows are drawn in, m */
const SHADOW_HALF = 110;

export interface RenderOptions {
  shadows: boolean;
  grass: boolean;
  scenery: boolean;
  fog: boolean;
  /** Bloom and grade */
  post: boolean;
  /** Device pixels per CSS pixel, capped */
  pixelRatio: number;
}

/**
 * The island, lit and drawn: physically based lighting with ACES tone
 * mapping, a warm sun with soft shadows that follow the camera, a sky-blue
 * fill, haze that matches the horizon. Everything heavy is instanced or
 * merged; nothing is post-processed.
 */
export class IslandRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 20000);
  readonly rider = new RiderModel();
  private readonly sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
  private readonly fill = new THREE.HemisphereLight(0xd6ecff, 0x56663a, 1.15);
  private readonly fog = new THREE.FogExp2(SKY.horizon.getHex(), 0.00016);
  private readonly scenery: ScatterLayer | null;
  private readonly terrain: TerrainLod;
  private readonly post: PostProcessing;
  private readonly grass: GrassLayer | null;
  private routeLine: THREE.Mesh | null = null;
  private readonly sunOffset = new THREE.Vector3();
  private options: RenderOptions = {
    shadows: true,
    grass: true,
    scenery: true,
    fog: true,
    post: true,
    pixelRatio: 1.5,
  };

  constructor(
    canvas: HTMLCanvasElement,
    private readonly island: IslandData,
    nature: NatureSet | null,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, this.options.pixelRatio),
    );

    this.scene.background = SKY.horizon.clone();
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

    this.post = new PostProcessing(this.renderer, this.scene, this.camera);
    this.scene.add(skyDome(16000));
    this.terrain = new TerrainLod(island.ground, island.biome);
    this.scene.add(this.terrain.object);
    this.scene.add(waterMesh(island.ground.relief, ISLAND_HALF_SIZE * 5));
    this.scene.add(lakeMesh(island.ground.relief));
    this.scene.add(roadMeshes(island.roads));
    this.scene.add(
      buildStructures(
        island.ground,
        island.roads,
        island.houses,
        island.nodeAt,
      ),
    );
    this.rider.object.traverse((child) => {
      child.castShadow = true;
    });
    this.scene.add(this.rider.object);

    if (nature) {
      this.scenery = new ScatterLayer(nature, island.scenery, SCENERY_BANDS);
      this.scene.add(this.scenery.object);
      this.grass = new GrassLayer(nature, GRASS_MODELS, GROUND_TILE, (tx, tz) =>
        scatterGroundTile(island.ground, island.biome, island.seed, tx, tz),
      );
      this.scene.add(this.grass.object);
    } else {
      this.scenery = null;
      this.grass = null;
    }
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
    // Low sun: warmer and dimmer, longer shadows
    const low = 1 - Math.min(1, elevation / 0.9);
    this.sun.color.setHSL(0.09, 0.6 + low * 0.3, 0.92 - low * 0.18);
    this.sun.intensity = 2.5 - low * 0.8;
  }

  setOptions(change: Partial<RenderOptions>) {
    this.options = { ...this.options, ...change };
    this.sun.castShadow = this.options.shadows;
    this.scenery?.setShadows(this.options.shadows);
    if (this.scenery) this.scenery.object.visible = this.options.scenery;
    if (this.grass) this.grass.object.visible = this.options.grass;
    this.scene.fog = this.options.fog ? this.fog : null;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, this.options.pixelRatio),
    );
  }

  setSize(width: number, height: number) {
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

  ground(x: number, z: number) {
    return this.island.ground.height(x, z);
  }

  /** Draws a frame; `focus` is what the shadows and the detail centre on */
  render(dtS: number, focus: THREE.Vector3) {
    islandUniforms.uTime.value += dtS;
    this.sun.position.copy(focus).add(this.sunOffset);
    this.sun.target.position.copy(focus);
    // Shadow texels snapped to the world: no shimmering as the camera moves
    const texel = (2 * SHADOW_HALF) / this.sun.shadow.mapSize.x;
    this.sun.target.position.x = Math.round(focus.x / texel) * texel;
    this.sun.target.position.z = Math.round(focus.z / texel) * texel;
    this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
    this.terrain.update(focus.x, focus.z);
    if (this.options.scenery) this.scenery?.update(focus.x, focus.z);
    if (this.options.grass) this.grass?.update(focus.x, focus.z);
    this.post.render(this.scene, this.camera);
  }

  stats() {
    const info = this.renderer.info.render;
    return {
      calls: info.calls,
      triangles: info.triangles,
      trees: this.scenery?.drawn() ?? 0,
      grass: this.grass?.drawn() ?? 0,
    };
  }

  dispose() {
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
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
