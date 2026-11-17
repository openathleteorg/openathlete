import * as THREE from 'three';

import {
  roadMeshes,
  sceneryMeshes,
  skyDome,
  terrainMesh,
  waterMesh,
} from './build-world';
import { PALETTE } from './palette';
import { RiderModel } from './rider-model';
import { poseAt } from './route-path';
import type { WorldData } from './world-data';

export interface RiderView {
  distanceM: number;
  speedMs: number;
  cadenceRpm: number;
  grade: number;
}

/** m right of the road's centre: riders keep to their side */
const LANE_OFFSET = 1.6;
/** Chase camera, behind and above the rider */
const CAMERA_BACK = 7;
const CAMERA_UP = 2.9;

/**
 * Draws a world and the rider in it. Owns the WebGL context; the ride loop
 * calls `frame` with the physics' state, so the picture and the numbers
 * never disagree.
 */
export class WorldRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000);
  private readonly rider = new RiderModel();
  private readonly yaw = new THREE.Group();
  private readonly pitch = new THREE.Group();
  private readonly sun = new THREE.DirectionalLight(PALETTE.sun, 1.7);
  private readonly cameraTarget = new THREE.Vector3();
  private cameraReady = false;
  private readonly disposables: { dispose(): void }[] = [];
  /** Frames per second, averaged, for the dev panel */
  fps = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly world: WorldData,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    // Sharp enough on a retina screen, without rendering 4× the pixels
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

    const horizon = new THREE.Color(PALETTE.skyHorizon);
    this.scene.background = horizon;
    // Fog hides the far edge and lets the GPU skip nothing but feel vast
    this.scene.fog = new THREE.Fog(horizon, 250, 2200);
    this.scene.add(
      new THREE.HemisphereLight(
        PALETTE.hemisphereSky,
        PALETTE.hemisphereGround,
        1.25,
      ),
    );
    this.scene.add(this.sun, this.sun.target);

    const sky = skyDome(4000);
    const terrain = terrainMesh(world.terrain, world.seed);
    const road = roadMeshes(world.path);
    const water = waterMesh(world.terrain);
    const scenery = sceneryMeshes(world.props);
    this.scene.add(sky, terrain, road, water, scenery);
    this.track(sky, terrain, road, water, scenery);

    this.pitch.add(this.rider.object);
    this.yaw.add(this.pitch);
    this.scene.add(this.yaw);
    this.track(this.rider.object);
  }

  private track(...objects: THREE.Object3D[]) {
    for (const object of objects)
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          this.disposables.push(child.geometry);
          const material = child.material as THREE.Material | THREE.Material[];
          for (const m of Array.isArray(material) ? material : [material])
            this.disposables.push(m);
        }
      });
  }

  setSize(width: number, height: number) {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  frame(dtS: number, view: RiderView) {
    if (dtS > 0) this.fps += (1 / dtS - this.fps) * 0.05;
    const pose = poseAt(this.world.path, view.distanceM);
    const x = pose.x - pose.dz * LANE_OFFSET;
    const z = pose.z + pose.dx * LANE_OFFSET;
    this.yaw.position.set(x, pose.y + 0.25, z);
    this.yaw.rotation.y = -Math.atan2(pose.dz, pose.dx);
    this.pitch.rotation.z = Math.atan(view.grade);
    this.rider.update(dtS, view.cadenceRpm, view.speedMs);

    // The camera follows with a lag, as a motorbike would: exponential
    // smoothing, independent of the frame rate
    const desired = new THREE.Vector3(
      x - pose.dx * CAMERA_BACK,
      pose.y + 0.25 + CAMERA_UP,
      z - pose.dz * CAMERA_BACK,
    );
    const look = new THREE.Vector3(
      x + pose.dx * 5,
      pose.y + 1.2,
      z + pose.dz * 5,
    );
    if (!this.cameraReady) {
      this.camera.position.copy(desired);
      this.cameraTarget.copy(look);
      this.cameraReady = true;
    } else {
      const k = 1 - Math.exp(-dtS * 3.5);
      this.camera.position.lerp(desired, k);
      this.cameraTarget.lerp(look, k);
    }
    // Never under the ground on a crest
    this.camera.position.y = Math.max(this.camera.position.y, pose.y + 1.2);
    this.camera.lookAt(this.cameraTarget);

    // The sun follows the rider: lighting stays the same everywhere
    this.sun.target.position.set(x, pose.y, z);
    this.sun.position.set(x - 60, pose.y + 100, z + 35);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    for (const item of this.disposables) item.dispose();
    this.renderer.dispose();
  }
}
