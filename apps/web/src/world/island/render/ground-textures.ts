import * as THREE from 'three';

import { rng } from '../../scene/random';

/**
 * The island's surfaces, painted when it loads, in the realistic-cartoon
 * way of Zwift's ground: grass drawn blade by blade in a few greens,
 * darker at the roots and lit at the tips; soil with its pebbles and
 * clods; rock in strata; rippled sand; asphalt with its aggregate; the
 * gravel of the shoulders. Each is a tileable square, drawn on a canvas
 * with every stroke repeated across the edges.
 *
 * Two array textures, one layer a surface:
 * - colour: RGB the surface's colour, scaled so its mean is mid-grey: a
 *   material multiplies its own (painted) colour by twice it, so the
 *   island keeps its palette and gains the surface's detail;
 * - relief: RG the normal's x and z, A the height (surfaces blend along
 *   their relief: the soil shows between the grass's tufts).
 */

export const GROUND_LAYERS = {
  grass: 0,
  soil: 1,
  rock: 2,
  sand: 3,
  asphalt: 4,
  gravel: 5,
} as const;
/** m per tile of each layer, in the same order */
export const GROUND_TILE_SIZE = [1.7, 2.4, 6, 3, 2.2, 1.6];

const SIZE = 512;

type Paint = (c: CanvasRenderingContext2D, random: () => number) => void;

/** Draws `draw` at (x, y) and wherever it would cross the tile's edges */
function wrapped(
  x: number,
  y: number,
  reach: number,
  draw: (x: number, y: number) => void,
) {
  for (const dx of [-SIZE, 0, SIZE])
    for (const dy of [-SIZE, 0, SIZE]) {
      if (x + dx < -reach || x + dx > SIZE + reach) continue;
      if (y + dy < -reach || y + dy > SIZE + reach) continue;
      draw(x + dx, y + dy);
    }
}

/** Soft blotches of colour, large and faint: the ground is never one tone */
function blotches(
  c: CanvasRenderingContext2D,
  random: () => number,
  colours: string[],
  count: number,
  size: [number, number],
  alpha: number,
) {
  for (let i = 0; i < count; i += 1) {
    const r = size[0] + random() * (size[1] - size[0]);
    const colour = colours[Math.floor(random() * colours.length)];
    wrapped(random() * SIZE, random() * SIZE, r, (x, y) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, colour);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalAlpha = alpha;
      c.fillStyle = g;
      c.fillRect(x - r, y - r, 2 * r, 2 * r);
    });
  }
  c.globalAlpha = 1;
}

const grass: Paint = (c, random) => {
  c.fillStyle = '#4f7d2c';
  c.fillRect(0, 0, SIZE, SIZE);
  blotches(
    c,
    random,
    ['#3d6a22', '#6f9a35', '#86a23e', '#5b8a30'],
    50,
    [40, 120],
    0.55,
  );
  // Blades: the dark ones first, deep in the sward, the lit ones on top
  const layers = [
    {
      count: 7000,
      colours: ['#2f5a1c', '#3a6922', '#44742a'],
      length: [10, 20],
      width: 2.2,
    },
    {
      count: 7000,
      colours: ['#5a8c2e', '#679a34', '#4f8429'],
      length: [9, 18],
      width: 1.8,
    },
    {
      count: 4500,
      colours: ['#80b240', '#93c24a', '#a7c955', '#b9c862'],
      length: [7, 14],
      width: 1.4,
    },
  ];
  for (const layer of layers)
    for (let i = 0; i < layer.count; i += 1) {
      const length =
        layer.length[0] + random() * (layer.length[1] - layer.length[0]);
      // Mostly upright in the picture: the sward leans one way, a little
      const angle = -Math.PI / 2 + (random() - 0.5) * 1.6;
      const bend = (random() - 0.5) * length * 0.6;
      const colour = layer.colours[Math.floor(random() * layer.colours.length)];
      wrapped(random() * SIZE, random() * SIZE, length, (x, y) => {
        const tx = x + Math.cos(angle) * length;
        const ty = y + Math.sin(angle) * length;
        c.strokeStyle = colour;
        c.lineWidth = layer.width;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(x, y);
        c.quadraticCurveTo((x + tx) / 2 + bend, (y + ty) / 2, tx, ty);
        c.stroke();
      });
    }
  // A few daisies and buttercups, sparse
  for (let i = 0; i < 26; i += 1) {
    const daisy = random() < 0.7;
    wrapped(random() * SIZE, random() * SIZE, 6, (x, y) => {
      c.fillStyle = daisy ? '#f6f3e6' : '#f1cf45';
      for (let p = 0; p < 5; p += 1) {
        const a = (p / 5) * Math.PI * 2;
        c.beginPath();
        c.arc(
          x + Math.cos(a) * 2.2,
          y + Math.sin(a) * 2.2,
          1.6,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
      c.fillStyle = '#e9b52f';
      c.beginPath();
      c.arc(x, y, 1.2, 0, Math.PI * 2);
      c.fill();
    });
  }
};

/** Pebbles and stones: a shadow below, the stone, a lit edge above */
function stones(
  c: CanvasRenderingContext2D,
  random: () => number,
  count: number,
  size: [number, number],
  colours: string[],
) {
  for (let i = 0; i < count; i += 1) {
    const r = size[0] + random() * (size[1] - size[0]);
    const squash = 0.6 + random() * 0.4;
    const turn = random() * Math.PI;
    const colour = colours[Math.floor(random() * colours.length)];
    wrapped(random() * SIZE, random() * SIZE, r * 2, (x, y) => {
      const ellipse = (dx: number, dy: number, scale: number) => {
        c.beginPath();
        c.ellipse(
          x + dx,
          y + dy,
          r * scale,
          r * squash * scale,
          turn,
          0,
          Math.PI * 2,
        );
        c.fill();
      };
      c.fillStyle = 'rgba(40,30,20,0.45)';
      ellipse(r * 0.18, r * 0.25, 1.08);
      c.fillStyle = colour;
      ellipse(0, 0, 1);
      c.fillStyle = 'rgba(255,250,235,0.35)';
      ellipse(-r * 0.2, -r * 0.22, 0.55);
    });
  }
}

/** Short straight strokes: dry stems, straw */
function stems(
  c: CanvasRenderingContext2D,
  random: () => number,
  count: number,
  colours: string[],
) {
  for (let i = 0; i < count; i += 1) {
    const length = 6 + random() * 10;
    const angle = random() * Math.PI * 2;
    const colour = colours[Math.floor(random() * colours.length)];
    wrapped(random() * SIZE, random() * SIZE, length, (x, y) => {
      c.strokeStyle = colour;
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
      c.stroke();
    });
  }
}

const soil: Paint = (c, random) => {
  c.fillStyle = '#8c6c4a';
  c.fillRect(0, 0, SIZE, SIZE);
  blotches(
    c,
    random,
    ['#6f523a', '#a5865f', '#7d5f43', '#b49a72'],
    70,
    [30, 110],
    0.6,
  );
  // Clods: darker lumps with a lit top, then the small stones
  stones(c, random, 260, [6, 14], ['#7a5c40', '#836447', '#6d523a']);
  stones(
    c,
    random,
    900,
    [1.6, 4],
    ['#b8a588', '#c9baa0', '#9d8b70', '#d6cbb5'],
  );
  stems(c, random, 500, ['#b7a46a', '#8f8a4c']);
};

const rock: Paint = (c, random) => {
  c.fillStyle = '#a49985';
  c.fillRect(0, 0, SIZE, SIZE);
  // Strata: bands across, wavering, each its own shade, a joint under each
  let y = 0;
  while (y < SIZE) {
    const h = Math.min(SIZE - y, 18 + random() * 40);
    const shade = 140 + Math.floor(random() * 60);
    const phase = random() * 6;
    c.fillStyle = `rgb(${shade + 8},${shade},${shade - 14})`;
    c.beginPath();
    c.moveTo(0, y);
    // Two whole waves across: the bands meet themselves at the tile's edge
    for (let x = 0; x <= SIZE; x += 16)
      c.lineTo(x, y + Math.sin((x / SIZE) * Math.PI * 4 + phase) * 4);
    for (let x = SIZE; x >= 0; x -= 16)
      c.lineTo(x, y + h + Math.sin((x / SIZE) * Math.PI * 4 + phase) * 4);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(60,50,40,0.5)';
    c.lineWidth = 2;
    c.beginPath();
    for (let x = 0; x <= SIZE; x += 16)
      c.lineTo(x, y + h + Math.sin((x / SIZE) * Math.PI * 4 + phase) * 4);
    c.stroke();
    y += h;
  }
  blotches(c, random, ['#7d7466', '#c8bea8', '#8e8a6e'], 60, [20, 80], 0.5);
  // Cracks down the face, and lichen
  for (let i = 0; i < 70; i += 1) {
    const dx = (random() - 0.5) * 10;
    const dy = 20 + random() * 30;
    wrapped(random() * SIZE, random() * SIZE, 40, (x, yy) => {
      c.strokeStyle = 'rgba(55,45,38,0.55)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x, yy);
      c.lineTo(x + dx, yy + dy);
      c.stroke();
    });
  }
  blotches(c, random, ['#b5b06a', '#cfc98a'], 40, [4, 12], 0.7);
};

const sand: Paint = (c, random) => {
  c.fillStyle = '#e3cf9c';
  c.fillRect(0, 0, SIZE, SIZE);
  blotches(c, random, ['#d6bf88', '#ecdcb0', '#cdb27a'], 60, [30, 100], 0.6);
  // Ripples: soft dark lines across, wandering, whole waves so they tile
  for (let i = 0; i < 32; i += 1) {
    const y0 = (i / 32) * SIZE;
    c.strokeStyle = 'rgba(150,120,70,0.22)';
    c.lineWidth = 3;
    c.beginPath();
    for (let x = 0; x <= SIZE; x += 8)
      c.lineTo(x, y0 + Math.sin((x / SIZE) * Math.PI * 4 + i) * 6);
    c.stroke();
  }
  stones(c, random, 500, [0.8, 2], ['#b8a382', '#f2ead4', '#9d8d72']);
};

const asphalt: Paint = (c, random) => {
  c.fillStyle = '#3b3e44';
  c.fillRect(0, 0, SIZE, SIZE);
  // Faint and small: seen flat ahead of the camera, large blotches were
  // drawn out across the road into pale bands
  blotches(c, random, ['#383b41', '#3e4147', '#3a3d43'], 60, [10, 30], 0.35);
  // The aggregate: thousands of chips, close in tone, a few paler stones:
  // brighter, they read as snow
  for (let i = 0; i < 26000; i += 1) {
    const r = 0.6 + random() * 1.4;
    const g = 46 + Math.floor(random() * 38);
    c.fillStyle = `rgb(${g},${g + 2},${g + 5})`;
    c.fillRect(random() * SIZE, random() * SIZE, r, r);
  }
  stones(c, random, 260, [1, 2], ['#6d6c6a', '#77756f', '#626165']);
};

const gravel: Paint = (c, random) => {
  c.fillStyle = '#8a7d66';
  c.fillRect(0, 0, SIZE, SIZE);
  blotches(c, random, ['#7a6d57', '#9d9078', '#6e6656'], 40, [30, 100], 0.5);
  stones(
    c,
    random,
    2600,
    [2.4, 6],
    ['#b3a68c', '#a39785', '#c4b9a3', '#8f8576', '#9a8a6c'],
  );
  stones(c, random, 2000, [1, 2.2], ['#d2c8b3', '#7c7262']);
};

const PAINTS: Paint[] = [grass, soil, rock, sand, asphalt, gravel];
/** How strongly each surface's relief bends the light */
const RELIEF = [2.2, 3, 3.5, 1.4, 1.2, 3];

export interface GroundTextures {
  colour: THREE.DataArrayTexture;
  relief: THREE.DataArrayTexture;
}

let shared: GroundTextures | null = null;

/** The surfaces, painted once and shared by the terrain and the roads */
export function groundTextures(): GroundTextures {
  if (shared) return shared;
  const layers = PAINTS.length;
  const colour = new Uint8Array(SIZE * SIZE * 4 * layers);
  const relief = new Uint8Array(SIZE * SIZE * 4 * layers);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  PAINTS.forEach((paint, layer) => {
    c.clearRect(0, 0, SIZE, SIZE);
    paint(c, rng(700 + layer * 31));
    const pixels = c.getImageData(0, 0, SIZE, SIZE).data;
    // The mean colour, to scale the layer to mid-grey
    const mean = [0, 0, 0];
    const height = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      for (let k = 0; k < 3; k += 1) mean[k] += pixels[i * 4 + k];
      height[i] =
        (pixels[i * 4] * 0.3 +
          pixels[i * 4 + 1] * 0.55 +
          pixels[i * 4 + 2] * 0.15) /
        255;
    }
    for (let k = 0; k < 3; k += 1) mean[k] /= SIZE * SIZE;
    const at = (x: number, y: number) =>
      height[
        (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)
      ];
    for (let y = 0; y < SIZE; y += 1)
      for (let x = 0; x < SIZE; x += 1) {
        const i = y * SIZE + x;
        const o = (layer * SIZE * SIZE + i) * 4;
        for (let k = 0; k < 3; k += 1)
          colour[o + k] = Math.min(
            255,
            Math.round((pixels[i * 4 + k] / mean[k]) * 127.5),
          );
        colour[o + 3] = 255;
        // The normal from the brightness, read as height over a few texels
        const nx = (at(x - 2, y) - at(x + 2, y)) * RELIEF[layer];
        const nz = (at(x, y - 2) - at(x, y + 2)) * RELIEF[layer];
        const l = Math.hypot(nx, 1, nz);
        relief[o] = Math.round((nx / l) * 127.5 + 127.5);
        relief[o + 1] = Math.round((nz / l) * 127.5 + 127.5);
        relief[o + 2] = 128;
        relief[o + 3] = Math.round(Math.min(1, Math.max(0, height[i])) * 255);
      }
  });
  const make = (data: Uint8Array) => {
    const texture = new THREE.DataArrayTexture(data, SIZE, SIZE, layers);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  };
  shared = { colour: make(colour), relief: make(relief) };
  return shared;
}

/** Gives a shader the two arrays SURFACE_GLSL reads */
export function withSurfaces(shader: {
  uniforms: Record<string, THREE.IUniform>;
}) {
  const textures = groundTextures();
  shader.uniforms.uSurfaceColour = { value: textures.colour };
  shader.uniforms.uSurfaceRelief = { value: textures.relief };
}

/**
 * Sampling the layers in a shader, tiled with no visible repeat: the tile
 * is shifted by a different offset in each patch of a slow noise, two
 * neighbouring offsets blended (Quilez, "texture repetition"). Needs
 * `islandNoise`. Returns the relief (RG normal, A height), the colour in
 * `tint` (1 = the material's own).
 */
export const SURFACE_GLSL = /* glsl */ `
uniform highp sampler2DArray uSurfaceColour;
uniform highp sampler2DArray uSurfaceRelief;
vec4 islandLayer(vec2 uv, float layer, out vec3 tint) {
  vec2 gx = dFdx(uv);
  vec2 gy = dFdy(uv);
  float k = islandNoise(uv * 0.13) * 8.0;
  float i = floor(k);
  float f = fract(k);
  vec2 a = sin(vec2(3.0, 7.0) * i);
  vec2 b = sin(vec2(3.0, 7.0) * (i + 1.0));
  vec4 ra = textureGrad(uSurfaceRelief, vec3(uv + a, layer), gx, gy);
  vec4 rb = textureGrad(uSurfaceRelief, vec3(uv + b, layer), gx, gy);
  vec3 ca = textureGrad(uSurfaceColour, vec3(uv + a, layer), gx, gy).rgb;
  vec3 cb = textureGrad(uSurfaceColour, vec3(uv + b, layer), gx, gy).rgb;
  float w = smoothstep(0.2, 0.8, f - 0.1 * (ra.a - rb.a));
  tint = mix(ca, cb, w) * 2.0;
  return mix(ra, rb, w);
}
`;
