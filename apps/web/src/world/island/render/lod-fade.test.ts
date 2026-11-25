import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { fadedMaterial, lodEye } from './lod-fade';

const RANGE = { inStart: 0, inEnd: 0, outStart: 100, outEnd: 120 };

function compiled(material: THREE.Material) {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.depth.vertexShader,
    fragmentShader: THREE.ShaderLib.depth.fragmentShader,
  };
  material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    null as unknown as THREE.WebGLRenderer,
  );
  return shader;
}

describe('the fade between levels of detail', () => {
  it('measures from the rider’s view, whichever camera draws', () => {
    // The sun's shadow pass draws with the sun as its camera, hundreds of
    // metres away: measured from there, every tree faded out of its shadow
    const depth = fadedMaterial(
      new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
      RANGE,
    );
    const shader = compiled(depth);
    expect(shader.uniforms.uLodEye).toBe(lodEye);
    expect(shader.vertexShader).toContain('distance(lodOrigin.xz, uLodEye.xz)');
    expect(shader.vertexShader).not.toContain('cameraPosition.xz');
  });

  it('gives materials of the same range the same faded twin', () => {
    const material = new THREE.MeshStandardMaterial();
    expect(fadedMaterial(material, RANGE)).toBe(
      fadedMaterial(material, { ...RANGE }),
    );
  });
});
