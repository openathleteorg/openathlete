import { describe, expect, it, vi } from 'vitest';

import { defaultQuality } from './settings';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
vi.stubGlobal('navigator', { hardwareConcurrency: 8 });

describe('the first quality', () => {
  it.each([
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified)', 'standard'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0)', 'standard'],
    ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11)', 'standard'],
    ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)', 'standard'],
    ['ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics Direct3D11)', 'standard'],
    ['ANGLE (AMD, AMD Radeon RX 6600 Direct3D11)', 'standard'],
    ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)', 'eco'],
    ['Intel(R) HD Graphics 400', 'eco'],
    ['ANGLE (AMD, AMD Radeon HD 5700 Direct3D11)', 'eco'],
    ['ANGLE (NVIDIA, NVIDIA GeForce GT 730 Direct3D11)', 'eco'],
    ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader)', 'flat'],
    ['ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)', 'flat'],
    [null, 'flat'],
  ])('%s: %s', (gpu, quality) => {
    expect(defaultQuality(gpu)).toBe(quality);
  });
});
