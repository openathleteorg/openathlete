import * as THREE from 'three';
import {
  FullScreenQuad,
  Pass,
} from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Ambient occlusion from the depth buffer alone: the light that cannot
 * reach the foot of a wall, the ground under a bush, the crease between a
 * roof and its chimney. Reading only the depth of the frame already drawn,
 * it sees exactly what was drawn (the wind in the trees, the morphing
 * ground, the dithered hand-overs) for one pass over the screen and a blur.
 *
 * For each pixel: its position from the depth, its normal from how the
 * position changes across the screen, then a dozen points around it within
 * a metre and a half, each counting as much as it rises over the pixel's
 * horizon. A depth-aware blur then smooths the pattern away.
 */

const AO_SHADER = {
  uniforms: {
    tDepth: { value: null as THREE.Texture | null },
    uInverseProjection: { value: new THREE.Matrix4() },
    uProjection: { value: new THREE.Matrix4() },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uRadius: { value: 2.2 },
  },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uInverseProjection;
uniform mat4 uProjection;
uniform vec2 uResolution;
uniform float uRadius;
varying vec2 vUv;

vec3 viewPosition(vec2 uv) {
  float depth = texture2D(tDepth, uv).r;
  vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 view = uInverseProjection * clip;
  return view.xyz / view.w;
}

void main() {
  float depth = texture2D(tDepth, vUv).r;
  if (depth >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewPosition(vUv);
  vec3 n = normalize(cross(dFdx(p), dFdy(p)));
  // The disc a world radius covers on screen here
  float screen = uRadius * uProjection[1][1] / -p.z * 0.5;
  if (screen * uResolution.y < 1.5) { gl_FragColor = vec4(1.0); return; }
  screen = min(screen, 0.12);
  // A per-pixel turn of the sample pattern: noise the blur takes away
  float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float occlusion = 0.0;
  const int SAMPLES = 12;
  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) + 0.5) / float(SAMPLES);
    float a = turn + float(i) * 2.39996;
    vec2 offset = vec2(cos(a), sin(a)) * screen * sqrt(t);
    vec3 s = viewPosition(vUv + offset * vec2(uResolution.y / uResolution.x, 1.0));
    vec3 v = s - p;
    float d = length(v);
    // Rising over the horizon counts; far away in depth does not. Steps
    // smaller than the depth buffer's own (the road's depth offset, the
    // seams between triangles at a grazing angle) do not either
    float height = dot(n, v) - 0.04 - 0.01 * -p.z;
    float rise = max(0.0, height / max(d, 1e-4));
    occlusion += rise * (1.0 - smoothstep(uRadius * 0.6, uRadius * 1.6, d));
  }
  occlusion /= float(SAMPLES);
  // Fades out with distance: far off it would only shimmer
  occlusion *= 1.0 - smoothstep(90.0, 220.0, -p.z);
  gl_FragColor = vec4(vec3(1.0 - occlusion), 1.0);
}`,
};

const COMPOSE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tOcclusion: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uStrength: { value: 2.4 },
    uNear: { value: 0.3 },
    uFar: { value: 20000 },
  },
  vertexShader: AO_SHADER.vertexShader,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tOcclusion;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uStrength;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;

float linear(float depth) {
  float z = depth * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}

void main() {
  vec4 colour = texture2D(tDiffuse, vUv);
  float centre = linear(texture2D(tDepth, vUv).r);
  // A 5 × 5 blur that keeps to the surface: no halo across an edge
  float sum = 0.0;
  float weights = 0.0;
  for (int y = -2; y <= 2; y++)
    for (int x = -2; x <= 2; x++) {
      vec2 uv = vUv + vec2(float(x), float(y)) * 1.5 / uResolution;
      float d = linear(texture2D(tDepth, uv).r);
      float w = 1.0 / (1.0 + abs(d - centre) / (centre * 0.02 + 0.05));
      sum += texture2D(tOcclusion, uv).r * w;
      weights += w;
    }
  float occlusion = 1.0 - (1.0 - sum / weights) * uStrength;
  gl_FragColor = vec4(colour.rgb * clamp(occlusion, 0.0, 1.0), colour.a);
}`,
};

export class AmbientOcclusionPass extends Pass {
  private readonly occlusion: THREE.WebGLRenderTarget;
  private readonly aoMaterial = new THREE.ShaderMaterial(AO_SHADER);
  private readonly composeMaterial = new THREE.ShaderMaterial(COMPOSE_SHADER);
  private readonly quad = new FullScreenQuad();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    super();
    this.occlusion = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.UnsignedByteType,
      format: THREE.RedFormat,
      depthBuffer: false,
    });
  }

  setSize(width: number, height: number) {
    // At half resolution: the blur hides it, and it costs a quarter
    const w = Math.max(1, Math.floor(width / 2));
    const h = Math.max(1, Math.floor(height / 2));
    this.occlusion.setSize(w, h);
    this.aoMaterial.uniforms.uResolution.value.set(w, h);
    this.composeMaterial.uniforms.uResolution.value.set(width, height);
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ) {
    const depth = readBuffer.depthTexture;
    if (!depth) return;
    const ao = this.aoMaterial.uniforms;
    ao.tDepth.value = depth;
    ao.uProjection.value.copy(this.camera.projectionMatrix);
    ao.uInverseProjection.value.copy(this.camera.projectionMatrixInverse);
    this.quad.material = this.aoMaterial;
    renderer.setRenderTarget(this.occlusion);
    this.quad.render(renderer);

    const compose = this.composeMaterial.uniforms;
    compose.tDiffuse.value = readBuffer.texture;
    compose.tOcclusion.value = this.occlusion.texture;
    compose.tDepth.value = depth;
    compose.uNear.value = this.camera.near;
    compose.uFar.value = this.camera.far;
    this.quad.material = this.composeMaterial;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.occlusion.dispose();
    this.aoMaterial.dispose();
    this.composeMaterial.dispose();
    this.quad.dispose();
  }
}
