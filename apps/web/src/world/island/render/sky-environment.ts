import * as THREE from 'three';

import { SKY } from './sky';

/**
 * The sky as the riders' glossy surfaces see it: a helmet's shell, a
 * frame's lacquer, a lens reflect the blue overhead, the pale horizon,
 * the sun's glow and the dark of the ground. A small prefiltered map
 * drawn from the sky's own colours, again when the sun moves; only the
 * riders' materials read it (the island's are matte), and only for their
 * reflections: the sky's light on them is the island's already.
 */
export class SkyEnvironment {
  private readonly generator: THREE.PMREMGenerator;
  private readonly scene = new THREE.Scene();
  private readonly uniforms = {
    uZenith: { value: SKY.zenith },
    uHorizon: { value: SKY.horizon },
    uGlow: { value: SKY.sunGlow },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
  };
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.generator = new THREE.PMREMGenerator(renderer);
    this.scene.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(10, 32, 16),
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          uniforms: this.uniforms,
          vertexShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
          fragmentShader: /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uSun;
varying vec3 vDirection;
void main() {
  vec3 d = normalize(vDirection);
  vec3 colour = mix(uHorizon, uZenith, pow(max(d.y, 0.0), 0.55));
  // The road and the fields below: dark, a little green
  colour = mix(colour, vec3(0.1, 0.11, 0.085), smoothstep(0.02, -0.12, d.y));
  // The sun: a broad glow, no hot disc a rough surface would sparkle with
  float sun = max(dot(d, normalize(uSun)), 0.0);
  colour += uGlow * (pow(sun, 8.0) * 0.6 + pow(sun, 48.0) * 2.4);
  gl_FragColor = vec4(colour, 1.0);
}`,
        }),
      ),
    );
  }

  /** The map now, or null before the first sun */
  get texture(): THREE.Texture | null {
    return this.target?.texture ?? null;
  }

  /** Draws the map again for the sun's place and the sky's colours */
  update(toSun: THREE.Vector3) {
    this.uniforms.uSun.value.copy(toSun);
    const next = this.generator.fromScene(this.scene, 0.03);
    this.target?.dispose();
    this.target = next;
    return next.texture;
  }

  dispose() {
    this.target?.dispose();
    this.generator.dispose();
    this.scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    });
  }
}
