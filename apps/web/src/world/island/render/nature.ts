import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { islandUniforms } from './shared';

/**
 * The nature set (Quaternius, CC0): every model as a few parts (bark,
 * leaves), at three levels of detail.
 *
 * - near: the model as made, casting shadows;
 * - mid: the same, without shadows (an impostor will take its place);
 * - far: a rough crown in the foliage's green, a few dozen triangles.
 */

export interface ModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

export interface NatureModel {
  name: string;
  near: ModelPart[];
  mid: ModelPart[];
  far: ModelPart[];
}

export type NatureSet = Map<string, NatureModel>;

const FOLIAGE = /leaves|leaf|grass|flowers/i;
const TREE = /tree|pine|bush/i;
const PINE = /pine/i;

/**
 * Wind, in the vertex shader: the whole plant leans with gusts that travel
 * across the island (phase from the instance's position), its leaves
 * flutter. Bending grows with height, so the trunk's foot stays put.
 */
function addWind(material: THREE.Material, strength: number) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = islandUniforms.uTime;
    shader.uniforms.uWind = islandUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nuniform float uWind;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
  vec2 anchor = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  #else
  vec2 anchor = vec2(0.0);
  #endif
  float gust = sin(uTime * 1.3 + anchor.x * 0.021 + anchor.y * 0.017) * 0.6
    + sin(uTime * 2.9 + anchor.x * 0.07) * 0.25;
  float bend = max(transformed.y, 0.0) * ${strength.toFixed(4)} * uWind;
  transformed.x += gust * bend;
  transformed.z += gust * bend * 0.55;
  transformed += normal * sin(uTime * 5.0 + position.x * 2.7 + position.z * 3.1) * ${(strength * 2.5).toFixed(4)} * uWind;
}`,
      );
  };
  // Shaders differ by strength: keep their programs apart
  material.customProgramCacheKey = () => `wind-${strength}`;
}

/**
 * Leaves that stay leaves at a distance. Mipmaps average a card's alpha
 * down until the alpha test throws the whole crown away; this scales the
 * alpha back up with the mip level, then sharpens it to a one-pixel edge
 * that alpha to coverage antialiases (after Ben Golus, "Anti-aliased Alpha
 * Test", 2017).
 */
const KEEP_ALPHA = /* glsl */ `
#ifdef USE_MAP
{
  vec2 texel = vMapUv * vec2(textureSize(map, 0));
  vec2 dx = dFdx(texel);
  vec2 dy = dFdy(texel);
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  diffuseColor.a *= 1.0 + lod * 0.28;
  diffuseColor.a = (diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), 0.0001) + 0.5;
}
#endif
#include <alphatest_fragment>`;

function patchFoliage(material: THREE.MeshStandardMaterial, strength: number) {
  addWind(material, strength);
  const wind = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    wind(shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <alphatest_fragment>', KEEP_ALPHA)
      // Light through the leaves: a crown is never as dark as a rock
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.22;',
      );
  };
}

/** A copy of a texture with its colours remapped, alpha kept */
function recolour(
  texture: THREE.Texture,
  map: (r: number, g: number, b: number) => [number, number, number],
): THREE.Texture {
  const image = texture.image as CanvasImageSource & {
    width: number;
    height: number;
  };
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = map(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255);
    data[i] = r * 255;
    data[i + 1] = g * 255;
    data[i + 2] = b * 255;
  }
  context.putImageData(pixels, 0, 0);
  const out = new THREE.CanvasTexture(canvas);
  out.colorSpace = texture.colorSpace;
  out.flipY = texture.flipY;
  out.wrapS = texture.wrapS;
  out.wrapT = texture.wrapT;
  out.anisotropy = 4;
  return out;
}

/**
 * The pack's "_C" leaves are meant to be tinted: red as shipped. Bushes get
 * a fresh green from them; the few twisted trees keep their autumn red, the
 * island's touch of colour.
 */
const BUSH_GREEN = (r: number): [number, number, number] => [
  0.3 + r * 0.22,
  0.45 + r * 0.38,
  0.12 + r * 0.1,
];

/**
 * Plain floats for every attribute: meshopt stores positions as normalised
 * integers, which a transform would clamp back into [-1, 1].
 */
function toFloat(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const source = attribute as THREE.BufferAttribute;
    const array = new Float32Array(source.count * source.itemSize);
    for (let i = 0; i < source.count; i += 1)
      for (let c = 0; c < source.itemSize; c += 1)
        array[i * source.itemSize + c] = source.getComponent(i, c);
    out.setAttribute(name, new THREE.BufferAttribute(array, source.itemSize));
  }
  if (geometry.index) out.setIndex(geometry.index.clone());
  return out;
}

/** Leaves lit as a volume: normals pointing out from the crown's centre */
function crownNormals(geometry: THREE.BufferGeometry) {
  geometry.computeBoundingBox();
  const centre = geometry.boundingBox!.getCenter(new THREE.Vector3());
  // A crown is lit from its middle, a little low
  centre.y -=
    (geometry.boundingBox!.max.y - geometry.boundingBox!.min.y) * 0.15;
  const positions = geometry.getAttribute('position');
  const normals = new Float32Array(positions.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.count; i += 1) {
    v.fromBufferAttribute(positions, i).sub(centre).normalize();
    normals[i * 3] = v.x;
    normals[i * 3 + 1] = v.y;
    normals[i * 3 + 2] = v.z;
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

/** Grass and flowers lit like the ground they grow on */
function upNormals(geometry: THREE.BufferGeometry) {
  const count = geometry.getAttribute('position').count;
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) normals[i * 3 + 1] = 1;
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

/** Crowns seen from afar: the foliage's greens, in the haze */
const FAR_GREEN = {
  broadleaf: new THREE.Color().setHex(0x4f7a2c, THREE.SRGBColorSpace),
  pine: new THREE.Color().setHex(0x2f5a2e, THREE.SRGBColorSpace),
};
const farMaterials = {
  broadleaf: new THREE.MeshStandardMaterial({
    color: FAR_GREEN.broadleaf,
    roughness: 1,
    flatShading: true,
  }),
  pine: new THREE.MeshStandardMaterial({
    color: FAR_GREEN.pine,
    roughness: 1,
    flatShading: true,
  }),
};

/**
 * A rough crown: three lumpy balls for a broadleaf, a cone for a pine, a
 * few dozen triangles where the model has thousands.
 */
function crownBlob(box: THREE.Box3, pine: boolean): ModelPart {
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  let geometry: THREE.BufferGeometry;
  if (pine) {
    geometry = new THREE.ConeGeometry(0.5, 1, 7, 1);
    geometry.scale(size.x * 0.85, size.y, size.z * 0.85);
  } else {
    const balls = [
      [0, 0.05, 0, 0.8],
      [0.28, -0.12, 0.12, 0.6],
      [-0.25, -0.1, -0.18, 0.62],
    ].map(([x, y, z, r]) => {
      const ball = new THREE.IcosahedronGeometry(0.5 * r, 0);
      ball.translate(x, y, z);
      return ball;
    });
    geometry = mergeGeometries(balls)!;
    geometry.scale(size.x * 0.95, size.y * 0.85, size.z * 0.95);
  }
  geometry.translate(centre.x, centre.y, centre.z);
  geometry.computeVertexNormals();
  return {
    geometry,
    material: pine ? farMaterials.pine : farMaterials.broadleaf,
  };
}

export async function loadNature(url: string): Promise<NatureSet> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const set: NatureSet = new Map();

  /** One patched copy of each glTF material and variant, shared by every model using it */
  const materials = new Map<string, THREE.Material>();
  const patched = (source: THREE.Material, wind: number, bush: boolean) => {
    const tinted =
      bush && /_C$|TwistedTree/.test(source.name) && FOLIAGE.test(source.name);
    const key = `${source.uuid}:${wind}:${tinted}`;
    const known = materials.get(key);
    if (known) return known;
    const material = source.clone() as THREE.MeshStandardMaterial;
    if (FOLIAGE.test(source.name)) {
      material.alphaTest = 0.5;
      material.alphaToCoverage = true;
      material.side = THREE.DoubleSide;
      if (tinted && material.map)
        material.map = recolour(material.map, BUSH_GREEN);
      if (material.map) material.map.anisotropy = 4;
      patchFoliage(material, wind);
    }
    material.roughness = 1;
    material.metalness = 0;
    materials.set(key, material);
    return material;
  };

  gltf.scene.updateMatrixWorld(true);
  for (const root of gltf.scene.children) {
    // A tree bends by the metre; grass, a tenth of its height, bends more
    const wind = TREE.test(root.name) ? 0.012 : 0.09;
    const near: ModelPart[] = [];
    const mid: ModelPart[] = [];
    const crown: { box?: THREE.Box3 } = {};
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = toFloat(object.geometry as THREE.BufferGeometry);
      // The node's own transform is part of the model: meshopt's quantisation
      // stores the scale and offset there
      geometry.applyMatrix4(object.matrixWorld);
      const source = object.material as THREE.Material;
      const foliage = FOLIAGE.test(source.name);
      if (foliage && TREE.test(root.name)) {
        crownNormals(geometry);
        geometry.computeBoundingBox();
        crown.box = geometry.boundingBox!.clone();
      } else if (foliage) upNormals(geometry);
      const material = patched(source, wind, /bush/i.test(root.name));
      near.push({ geometry, material });
      mid.push({ geometry, material });
    });
    const far = crown.box ? [crownBlob(crown.box, PINE.test(root.name))] : [];
    set.set(root.name, { name: root.name, near, mid, far });
  }
  return set;
}
