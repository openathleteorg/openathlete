import * as THREE from 'three';

/**
 * The riders' own shadows. The sun's shadow map covers 340 m round the
 * camera for the houses and the trees: a texel is 17 cm, and a bike's
 * tubes or a rider's arm fall through it, so the riders had no shadow and
 * floated over the road. This is a second, small map for them alone: the
 * riders within a few metres of the player, drawn from the sun at a
 * centimetre a texel, read by everything the island draws (the road, the
 * verges, the walls, and the riders themselves: an arm shades the thigh
 * under it).
 *
 * It costs less than what it replaces: the riders are left out of the
 * large map, where each was drawn in full for nothing, and are drawn here
 * only when close.
 */

/** Half the side of the square the riders' shadows are drawn in, m */
export const NEAR_SHADOW_HALF = 12;
/** How far the map's camera stands back along the sun's ray, m */
const BACK = 40;
const DEPTH = 80;

export const nearShadowUniforms = {
  uNearShadowMap: { value: null as THREE.DepthTexture | null },
  /** World to the map: xy its texture coordinates, z its depth */
  uNearShadowMatrix: { value: new THREE.Matrix4() },
  /**
   * x: 1 when the map is drawn; y: a texel, in texture coordinates;
   * z: how far along its normal a surface is read from, m (it does not
   * shade itself); w: the same in depth
   */
  uNearShadow: { value: new THREE.Vector4(0, 1 / 2048, 0.012, 0.00022) },
};

/** Declared with the lights (see atmosphere.ts) */
export const NEAR_SHADOW_PARS_GLSL = /* glsl */ `
#ifdef USE_NEAR_SHADOW
uniform sampler2DShadow uNearShadowMap;
uniform mat4 uNearShadowMatrix;
uniform vec4 uNearShadow;
float islandNearShadow(vec3 world, vec3 normal) {
  if (uNearShadow.x < 0.5) return 1.0;
  vec3 c = (uNearShadowMatrix * vec4(world + normal * uNearShadow.z, 1.0)).xyz;
  // Fading out to the map's edge: a rider leaving it loses its shadow
  // softly, never along a line
  vec2 edge = abs(c.xy - 0.5) * 2.0;
  float inside = 1.0 - smoothstep(0.8, 1.0, max(edge.x, edge.y));
  if (inside <= 0.0 || c.z <= 0.0 || c.z >= 1.0) return 1.0;
  float z = c.z - uNearShadow.w;
  float t = uNearShadow.y * 1.6;
  // Five filtered taps: a penumbra a few centimetres wide
  float lit = (
    texture(uNearShadowMap, vec3(c.xy, z)) +
    texture(uNearShadowMap, vec3(c.xy + vec2(0.92, 0.38) * t, z)) +
    texture(uNearShadowMap, vec3(c.xy + vec2(-0.38, 0.92) * t, z)) +
    texture(uNearShadowMap, vec3(c.xy + vec2(-0.92, -0.38) * t, z)) +
    texture(uNearShadowMap, vec3(c.xy + vec2(0.38, -0.92) * t, z))
  ) * 0.2;
  return mix(1.0, lit, inside);
}
#endif
`;

/** The sun's light through the riders' shadows, at a lit point */
export const NEAR_SHADOW_LIGHT_GLSL = /* glsl */ `
#ifdef USE_NEAR_SHADOW
		directLight.color *= islandNearShadow( islandWorld, inverseTransformDirection( geometryNormal, viewMatrix ) );
#endif`;

/** Gives a shader the riders' shadows (with the atmosphere, see there) */
export function withNearShadow(shader: {
  uniforms: Record<string, THREE.IUniform>;
  fragmentShader: string;
}) {
  Object.assign(shader.uniforms, nearShadowUniforms);
  if (!shader.fragmentShader.startsWith('#define USE_NEAR_SHADOW'))
    shader.fragmentShader = `#define USE_NEAR_SHADOW\n${shader.fragmentShader}`;
}

export class NearShadow {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly camera = new THREE.OrthographicCamera(
    -NEAR_SHADOW_HALF,
    NEAR_SHADOW_HALF,
    NEAR_SHADOW_HALF,
    -NEAR_SHADOW_HALF,
    1,
    DEPTH,
  );
  /** Depth only; both faces, as the riders' sheets (a helmet's shell, a
   * spoke) have one */
  private readonly depth = new THREE.MeshBasicMaterial({
    colorWrite: false,
    side: THREE.DoubleSide,
  });
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly hidden: THREE.Object3D[] = [];
  private readonly toTexture = new THREE.Matrix4().set(
    0.5,
    0,
    0,
    0.5,
    0,
    0.5,
    0,
    0.5,
    0,
    0,
    0.5,
    0.5,
    0,
    0,
    0,
    1,
  );

  constructor(private readonly size = 2048) {
    const depthTexture = new THREE.DepthTexture(size, size);
    depthTexture.type = THREE.UnsignedIntType;
    // Compared by the sampler: each tap is already four, filtered
    depthTexture.compareFunction = THREE.LessEqualCompare;
    depthTexture.minFilter = THREE.LinearFilter;
    depthTexture.magFilter = THREE.LinearFilter;
    this.target = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      depthTexture,
      generateMipmaps: false,
    });
    nearShadowUniforms.uNearShadowMap.value = depthTexture;
    nearShadowUniforms.uNearShadow.value.y = 1 / size;
    nearShadowUniforms.uNearShadow.value.w = 0.018 / (DEPTH - 1);
  }

  /** No riders' shadows this frame (a modest device, the sun too low) */
  off() {
    nearShadowUniforms.uNearShadow.value.x = 0;
  }

  /**
   * Stands the map's camera over `focus`, looking down the sun's ray
   * (`toSun` points at the sun, unit), and tells the shaders where it is
   */
  place(focus: THREE.Vector3, toSun: THREE.Vector3) {
    // The map's axes on the ground; its middle snapped to its own texels,
    // so a shadow's edge does not crawl over the road as the rider moves
    this.right.set(0, 1, 0).cross(toSun);
    if (this.right.lengthSq() < 1e-6) this.right.set(1, 0, 0);
    this.right.normalize();
    this.up.crossVectors(toSun, this.right).normalize();
    const texel = (2 * NEAR_SHADOW_HALF) / this.size;
    const x = Math.round(focus.dot(this.right) / texel) * texel;
    const y = Math.round(focus.dot(this.up) / texel) * texel;
    this.at
      .copy(toSun)
      .multiplyScalar(focus.dot(toSun))
      .addScaledVector(this.right, x)
      .addScaledVector(this.up, y);
    this.camera.up.copy(this.up);
    this.camera.position.copy(this.at).addScaledVector(toSun, BACK);
    this.camera.lookAt(this.at);
    this.camera.updateMatrixWorld();
    nearShadowUniforms.uNearShadowMatrix.value
      .copy(this.toTexture)
      .multiply(this.camera.projectionMatrix)
      .multiply(this.camera.matrixWorldInverse);
    nearShadowUniforms.uNearShadow.value.x = 1;
  }

  /** Draws the casters, and only them, from the sun, round `focus` */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    casters: THREE.Object3D[],
    focus: THREE.Vector3,
    toSun: THREE.Vector3,
  ) {
    this.place(focus, toSun);

    this.hidden.length = 0;
    for (const child of scene.children)
      if (child.visible && !casters.includes(child)) {
        child.visible = false;
        this.hidden.push(child);
      }
    const before = {
      target: renderer.getRenderTarget(),
      override: scene.overrideMaterial,
      background: scene.background,
      shadows: renderer.shadowMap.autoUpdate,
    };
    scene.overrideMaterial = this.depth;
    scene.background = null;
    // The sun's own map is not drawn again for this
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(before.target);
    renderer.shadowMap.autoUpdate = before.shadows;
    scene.overrideMaterial = before.override;
    scene.background = before.background;
    for (const child of this.hidden) child.visible = true;
  }

  dispose() {
    this.off();
    nearShadowUniforms.uNearShadowMap.value = null;
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.depth.dispose();
  }
}
