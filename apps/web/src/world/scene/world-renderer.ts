import * as THREE from 'three';

import type { Quality } from '../settings';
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
/** Idle camera, circling the rider waiting at the start: m, rad/s */
const ORBIT_RADIUS = 8.5;
const ORBIT_UP = 2.6;
const ORBIT_SPEED = 0.12;

/** What each quality costs the GPU */
const QUALITY: Record<
  Quality,
  { pixelRatio: number; antialias: boolean; propShare: number; fps: number }
> = {
  eco: { pixelRatio: 1, antialias: false, propShare: 0.5, fps: 30 },
  standard: { pixelRatio: 1.5, antialias: true, propShare: 1, fps: 60 },
  high: { pixelRatio: 2, antialias: true, propShare: 1, fps: 0 },
};

export interface RendererOptions {
  quality: Quality;
  /** Jersey colour, as a CSS hex */
  jersey: string;
}

/**
 * Draws a world and the rider in it. Owns the WebGL context; the ride loop
 * calls `frame` with the physics' state, so the picture and the numbers
 * never disagree.
 */
export class WorldRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000);
  private readonly rider: RiderModel;
  private readonly yaw = new THREE.Group();
  private readonly pitch = new THREE.Group();
  private readonly sun = new THREE.DirectionalLight(PALETTE.sun, 1.7);
  private readonly cameraTarget = new THREE.Vector3();
  /** The camera has a place: from then on it glides, never jumps */
  private cameraPlaced = false;
  private orbit = 0;
  /** Seconds since the last drawn frame, to cap the frame rate */
  private sinceDraw = Infinity;
  private readonly minFrameS: number;
  private readonly disposables: { dispose(): void }[] = [];
  /** Frames per second, averaged, for the dev panel */
  fps = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly world: WorldData,
    options: RendererOptions,
  ) {
    const quality = QUALITY[options.quality];
    this.minFrameS = quality.fps ? 1 / quality.fps - 0.002 : 0;
    this.rider = new RiderModel(new THREE.Color(options.jersey).getHex());
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality.antialias,
      powerPreference: 'high-performance',
    });
    // Sharp enough on a retina screen, without rendering 4× the pixels
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, quality.pixelRatio),
    );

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
    // Fewer trees, evenly: the same world, thinner
    const step = Math.round(1 / quality.propShare);
    const scenery = sceneryMeshes(
      step > 1 ? world.props.filter((_, i) => i % step === 0) : world.props,
    );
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

  setJersey(color: string) {
    this.rider.setJersey(new THREE.Color(color).getHex());
  }

  /** Before the ride: the rider waits at the start, the camera circles */
  idle(dtS: number, distanceM: number) {
    this.orbit += dtS * ORBIT_SPEED;
    const pose = this.placeRider(distanceM, 0);
    this.rider.update(dtS, 0, 0);
    // Starts behind the rider, then turns: the world comes into view
    const angle = Math.atan2(pose.dz, pose.dx) + Math.PI + this.orbit;
    this.camera.position.set(
      pose.x + Math.cos(angle) * ORBIT_RADIUS,
      pose.y + ORBIT_UP,
      pose.z + Math.sin(angle) * ORBIT_RADIUS,
    );
    this.cameraTarget.set(pose.x, pose.y + 1, pose.z);
    this.camera.lookAt(this.cameraTarget);
    this.cameraPlaced = true;
    this.draw(dtS, pose);
  }

  private placeRider(distanceM: number, grade: number) {
    const pose = poseAt(this.world.path, distanceM);
    const x = pose.x - pose.dz * LANE_OFFSET;
    const z = pose.z + pose.dx * LANE_OFFSET;
    this.yaw.position.set(x, pose.y + 0.25, z);
    this.yaw.rotation.y = -Math.atan2(pose.dz, pose.dx);
    this.pitch.rotation.z = Math.atan(grade);
    return { x, y: pose.y, z, dx: pose.dx, dz: pose.dz };
  }

  private draw(dtS: number, at: { x: number; y: number; z: number }) {
    this.sinceDraw += dtS;
    if (this.sinceDraw < this.minFrameS) return;
    if (this.sinceDraw < 1) this.fps += (1 / this.sinceDraw - this.fps) * 0.05;
    this.sinceDraw = 0;
    // The sun follows the rider: lighting stays the same everywhere
    this.sun.target.position.set(at.x, at.y, at.z);
    this.sun.position.set(at.x - 60, at.y + 100, at.z + 35);
    this.renderer.render(this.scene, this.camera);
  }

  frame(dtS: number, view: RiderView) {
    const pose = this.placeRider(view.distanceM, view.grade);
    this.rider.update(dtS, view.cadenceRpm, view.speedMs);

    // The camera follows with a lag, as a motorbike would: exponential
    // smoothing, independent of the frame rate
    const desired = new THREE.Vector3(
      pose.x - pose.dx * CAMERA_BACK,
      pose.y + 0.25 + CAMERA_UP,
      pose.z - pose.dz * CAMERA_BACK,
    );
    const look = new THREE.Vector3(
      pose.x + pose.dx * 5,
      pose.y + 1.2,
      pose.z + pose.dz * 5,
    );
    if (!this.cameraPlaced) {
      this.camera.position.copy(desired);
      this.cameraTarget.copy(look);
      this.cameraPlaced = true;
    }
    const k = 1 - Math.exp(-dtS * 3.5);
    this.camera.position.lerp(desired, k);
    this.cameraTarget.lerp(look, k);
    // Never under the ground on a crest
    this.camera.position.y = Math.max(this.camera.position.y, pose.y + 1.2);
    this.camera.lookAt(this.cameraTarget);
    this.draw(dtS, pose);
  }

  dispose() {
    for (const item of this.disposables) item.dispose();
    this.renderer.dispose();
    // Frees the GPU now rather than when the canvas is collected
    this.renderer.forceContextLoss();
  }
}
