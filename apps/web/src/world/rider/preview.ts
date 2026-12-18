import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import { WorldRider } from '../scene/world-rider';
import type { RiderLook } from './look';

/**
 * The rider editor's stage: the player's rider on their bike in a soft
 * studio, pedalling easily, turning slowly on its own until dragged
 */
export class RiderPreview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private readonly controls: OrbitControls;
  private rider: WorldRider;
  /** The last look asked for: a slower one before it is let go */
  private asked = 0;
  private gone = false;
  private readonly environment: THREE.Texture;
  private frame = 0;
  private last = performance.now();
  private readonly ratio: number;
  /** Resolves when the first picture is on the canvas */
  readonly ready: Promise<void>;

  constructor(canvas: HTMLCanvasElement, look: RiderLook) {
    // The canvas at its size, in the screen's pixels, before its context
    // is made: every resize of a context's buffers afterwards holds the
    // page for several frames (and three resizes on each change of size
    // or of pixel ratio, so it is given pixels and a ratio of 1)
    this.ratio = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.max(1, Math.floor(canvas.clientWidth * this.ratio));
    canvas.height = Math.max(1, Math.floor(canvas.clientHeight * this.ratio));
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
    // Reading a program's log back waits for its link, the page held
    // meanwhile: for development only
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.environment = new THREE.PMREMGenerator(this.renderer).fromScene(
      new RoomEnvironment(),
      0.04,
    ).texture;
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = 0.55;
    // A key light from the front left, a cool rim from behind, the sky
    const key = new THREE.DirectionalLight(0xfff2e0, 2.4);
    key.position.set(2.5, 4, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -1.5;
    key.shadow.camera.right = 1.5;
    key.shadow.camera.top = 2;
    key.shadow.camera.bottom = -0.5;
    const rim = new THREE.DirectionalLight(0x9fd0ff, 1.4);
    rim.position.set(-3, 2.5, -2.5);
    this.scene.add(
      key,
      rim,
      new THREE.HemisphereLight(0xc8dcff, 0x2a2f4a, 0.6),
    );
    // A soft disc of shadow on the floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(1.4, 48),
      new THREE.ShadowMaterial({ opacity: 0.35 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.rider = new WorldRider(look);
    this.scene.add(this.rider.object);

    this.camera.position.set(2.6, 1.5, 3.2);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0.85, 0);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 6;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.8;
    // Taken in hand: it stops turning on its own
    this.controls.addEventListener('start', () => {
      this.controls.autoRotate = false;
    });

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.rider.update(dt, 70, 7, 0);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.frame = requestAnimationFrame(loop);
    };
    // The shaders compiled without holding the page (a fifth of a second
    // of it otherwise, as the editor opens), then the first frame
    this.ready = this.renderer
      .compileAsync(this.scene, this.camera)
      .catch(() => undefined)
      .then(() => {
        if (this.gone) return;
        this.last = performance.now();
        this.frame = requestAnimationFrame(loop);
      });
  }

  /**
   * Another look: its rider is put together beside the one shown, its
   * shaders compiled without holding the page, and only then swapped in.
   * The rider shown turns on meanwhile
   */
  async setLook(look: RiderLook) {
    this.asked += 1;
    const turn = this.asked;
    const next = new WorldRider(look);
    try {
      await this.renderer.compileAsync(next.object, this.camera, this.scene);
    } catch {
      // Compiled as it is first drawn instead
    }
    if (this.gone || turn !== this.asked) return next.dispose();
    next.takeOver(this.rider);
    this.scene.remove(this.rider.object);
    this.rider.dispose();
    this.rider = next;
    this.scene.add(next.object);
  }

  setSize(width: number, height: number) {
    const w = Math.max(1, Math.floor(width * this.ratio));
    const h = Math.max(1, Math.floor(height * this.ratio));
    const canvas = this.renderer.domElement;
    if (canvas.width !== w || canvas.height !== h)
      this.renderer.setSize(w, h, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    this.controls.dispose();
    this.rider.dispose();
    this.environment.dispose();
    this.renderer.dispose();
  }
}
