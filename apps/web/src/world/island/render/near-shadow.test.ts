import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { inIslandAir } from './atmosphere';
import {
  NEAR_SHADOW_HALF,
  NearShadow,
  nearShadowUniforms,
  withNearShadow,
} from './near-shadow';

const toSun = new THREE.Vector3(0.5, 0.6, -0.62).normalize();
const inMap = (p: THREE.Vector3) =>
  p.clone().applyMatrix4(nearShadowUniforms.uNearShadowMatrix.value);

describe('the riders’ shadow map', () => {
  it('is centred on the rider, to a texel', () => {
    const map = new NearShadow(1024);
    const rider = new THREE.Vector3(1234.56, 87.6, -4321.09);
    map.place(rider, toSun);
    const at = inMap(rider);
    expect(at.x).toBeCloseTo(0.5, 2);
    expect(at.y).toBeCloseTo(0.5, 2);
    expect(at.z).toBeGreaterThan(0.3);
    expect(at.z).toBeLessThan(0.7);
    expect(nearShadowUniforms.uNearShadow.value.x).toBe(1);
    map.dispose();
    expect(nearShadowUniforms.uNearShadow.value.x).toBe(0);
  });

  it('puts what shades a point between it and the sun', () => {
    const map = new NearShadow(1024);
    const road = new THREE.Vector3(10, 5, 20);
    map.place(road, toSun);
    // A hand 1.2 m up the sun's ray from a point of the road: the same
    // place in the map, nearer the sun
    const hand = road.clone().addScaledVector(toSun, 1.2);
    const a = inMap(road);
    const b = inMap(hand);
    expect(b.x).toBeCloseTo(a.x, 5);
    expect(b.y).toBeCloseTo(a.y, 5);
    expect(b.z).toBeLessThan(a.z);
    // The map's side: a rider at its edge is at the texture's edge
    const side = new THREE.Vector3(0, 1, 0).cross(toSun).normalize();
    const edge = inMap(road.clone().addScaledVector(side, NEAR_SHADOW_HALF));
    expect(Math.abs(edge.x - 0.5)).toBeCloseTo(0.5, 2);
    map.dispose();
  });

  it('does not crawl: the map moves by whole texels', () => {
    const map = new NearShadow(1024);
    const texel = (2 * NEAR_SHADOW_HALF) / 1024;
    const fixed = new THREE.Vector3(3, 0, 4);
    const seen = new Set<number>();
    for (let step = 0; step < 40; step += 1) {
      map.place(new THREE.Vector3(step * 0.0031, 0, step * 0.0017), toSun);
      // Where a fixed point of the road falls in the map, in texels
      const at = inMap(fixed).x * 1024;
      seen.add(Math.round((at - Math.floor(at)) * 1000));
    }
    // 12 cm of riding: a few whole steps of 2.3 cm, never a fraction
    expect(texel).toBeGreaterThan(0.02);
    expect(seen.size).toBe(1);
    map.dispose();
  });

  it('works under a sun straight overhead', () => {
    const map = new NearShadow(512);
    map.place(new THREE.Vector3(5, 0, 5), new THREE.Vector3(0, 1, 0));
    const at = inMap(new THREE.Vector3(5, 0, 5));
    expect(Number.isFinite(at.x) && Number.isFinite(at.y)).toBe(true);
    expect(at.x).toBeCloseTo(0.5, 1);
    map.dispose();
  });
});

describe('a material put in the island’s air', () => {
  const compile = (material: THREE.Material) => {
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: 'void main() {}',
      fragmentShader:
        '#include <lights_fragment_maps>\nvoid main() {\n#include <opaque_fragment>\n}',
    };
    material.onBeforeCompile(
      shader as unknown as THREE.WebGLProgramParametersWithUniforms,
      null as unknown as THREE.WebGLRenderer,
    );
    return shader;
  };

  it('keeps what its shader did, and reads the clouds and the shadows', () => {
    const material = new THREE.MeshStandardMaterial();
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uOwn = { value: 1 };
    };
    material.customProgramCacheKey = () => 'own';
    inIslandAir(material);
    const shader = compile(material);
    expect(shader.uniforms.uOwn.value).toBe(1);
    expect(shader.uniforms.uCloudSun).toBeDefined();
    expect(shader.uniforms.uNearShadowMap).toBe(
      nearShadowUniforms.uNearShadowMap,
    );
    expect(shader.fragmentShader.startsWith('#define USE_NEAR_SHADOW')).toBe(
      true,
    );
    // The sky's map lights nothing: reflections only
    expect(shader.fragmentShader).not.toContain(
      '#include <lights_fragment_maps>',
    );
    expect(shader.fragmentShader).not.toContain('getIBLIrradiance');
    // Its light is held: no pixel burns into a flare
    expect(shader.fragmentShader).toContain('min(outgoingLight, vec3(3.0))');
    expect(shader.fragmentShader.match(/islandNoFlare/g)).toHaveLength(1);
    expect(material.customProgramCacheKey()).toBe('own|island-air');
  });

  it('is put there once', () => {
    const material = new THREE.MeshStandardMaterial();
    inIslandAir(material);
    const hook = material.onBeforeCompile;
    inIslandAir(material);
    expect(material.onBeforeCompile).toBe(hook);
    expect(material.customProgramCacheKey().endsWith('|island-air')).toBe(true);
    expect(material.customProgramCacheKey().split('|island-air')).toHaveLength(
      2,
    );
  });

  it('defines the shadows once in a shader', () => {
    const shader = { uniforms: {}, fragmentShader: 'void main() {}' };
    withNearShadow(shader);
    withNearShadow(shader);
    expect(shader.fragmentShader.match(/USE_NEAR_SHADOW/g)).toHaveLength(1);
  });
});
