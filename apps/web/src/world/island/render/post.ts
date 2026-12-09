import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import { AmbientOcclusionPass } from './ambient-occlusion';

/**
 * The finish: the scene in HDR with 4× MSAA, ambient occlusion from its
 * depth, a soft bloom on what is
 * brightest (sun on the sea, white walls, clouds), ACES tone mapping, then
 * a grade in display space: a touch of saturation and contrast, warm
 * highlights, cool shadows, a light vignette. Four passes, the bloom at
 * half resolution.
 */
const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1.1 },
    uContrast: { value: 1.06 },
    uVignette: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, uSaturation);
  c = (c - 0.5) * uContrast + 0.5;
  // Split toning: warm light, cool shade
  c += mix(vec3(-0.012, 0.0, 0.025), vec3(0.025, 0.012, -0.015), smoothstep(0.2, 0.8, luma));
  vec2 d = vUv - 0.5;
  c *= 1.0 - uVignette * dot(d, d) * 1.6;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,
};

export class PostProcessing {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly occlusion: AmbientOcclusionPass;
  enabled = true;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    // The depth kept as a texture: the ambient occlusion reads it
    target.depthTexture = new THREE.DepthTexture(1, 1);
    target.depthTexture.type = THREE.FloatType;
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.occlusion = new AmbientOcclusionPass(
      camera as THREE.PerspectiveCamera,
    );
    this.composer.addPass(this.occlusion);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.55, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(new ShaderPass(GRADE));
  }

  setSize(width: number, height: number) {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.bloom.resolution.set(width / 2, height / 2);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    if (this.enabled) this.composer.render();
    else this.renderer.render(scene, camera);
  }

  dispose() {
    this.composer.dispose();
  }
}
