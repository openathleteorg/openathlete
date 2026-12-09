import * as THREE from 'three';

/**
 * Free flight over the island, for review: click to grab the mouse, look
 * around, WASD to move, Space/E up, C/Q down, Shift for speed, the wheel
 * to change the cruising speed. Never below the ground.
 */
export class FlyControls {
  yaw = 0;
  pitch = -0.25;
  /** Cruising speed, m/s */
  speed = 40;
  private readonly keys = new Set<string>();
  private readonly disposers: (() => void)[] = [];

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly element: HTMLElement,
    private readonly ground: (x: number, z: number) => number,
  ) {
    const on = <K extends keyof WindowEventMap>(
      target: Window | HTMLElement,
      type: K,
      listener: (event: WindowEventMap[K]) => void,
    ) => {
      target.addEventListener(type, listener as EventListener);
      this.disposers.push(() =>
        target.removeEventListener(type, listener as EventListener),
      );
    };
    on(element, 'click', () => {
      if (document.pointerLockElement !== element)
        void element.requestPointerLock();
    });
    on(window, 'mousemove', (event) => {
      if (document.pointerLockElement !== element) return;
      this.yaw -= event.movementX * 0.0022;
      this.pitch = Math.max(
        -1.5,
        Math.min(1.5, this.pitch - event.movementY * 0.0022),
      );
    });
    on(window, 'keydown', (event) => {
      if ((event.target as HTMLElement).closest('input, select, textarea'))
        return;
      this.keys.add(event.code);
    });
    on(window, 'keyup', (event) => this.keys.delete(event.code));
    on(window, 'blur', () => this.keys.clear());
    on(element, 'wheel', (event) => {
      event.preventDefault();
      this.speed = Math.max(
        2,
        Math.min(600, this.speed * (event.deltaY > 0 ? 0.85 : 1.18)),
      );
    });
  }

  /** Looks from where the camera is towards a point */
  lookAt(target: THREE.Vector3) {
    const d = target.clone().sub(this.camera.position);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }

  update(dtS: number) {
    const forward = new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const move = new THREE.Vector3();
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) move.add(forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) move.sub(forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move.add(right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move.sub(right);
    if (this.keys.has('Space') || this.keys.has('KeyE')) move.y += 1;
    if (this.keys.has('KeyC') || this.keys.has('KeyQ')) move.y -= 1;
    const boost =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 4 : 1;
    if (move.lengthSq() > 0)
      this.camera.position.addScaledVector(
        move.normalize(),
        this.speed * boost * dtS,
      );
    const floor =
      this.ground(this.camera.position.x, this.camera.position.z) + 1.6;
    this.camera.position.y = Math.max(floor, this.camera.position.y);
    this.camera.lookAt(this.camera.position.clone().add(forward));
  }

  dispose() {
    for (const dispose of this.disposers) dispose();
    if (document.pointerLockElement === this.element)
      document.exitPointerLock();
  }
}
