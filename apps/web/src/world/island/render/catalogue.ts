import * as THREE from 'three';

import { RiderModel } from '../../scene/rider-model';
import { FAUNA_MODELS } from './fauna';
import { type ModelPart, buildKit } from './kit';
import { PROP_MODELS } from './props';
import { STRUCTURE_MODELS } from './structures';

/**
 * Every model of the island in one list, built by the same functions the
 * island uses: what the catalogue shows is what the rider sees.
 */
export interface CatalogueEntry {
  id: string;
  family: string;
  /** The model up close, and the stand-in drawn far away when it has one */
  near: () => THREE.Object3D;
  far?: () => THREE.Object3D;
}

export const FAMILY_LABELS: Record<string, string> = {
  trees: 'Arbres',
  plants: 'Buissons, herbe, fleurs',
  rocks: 'Rochers',
  crops: 'Cultures et haies',
  houses: 'Maisons',
  village: 'Village',
  landmarks: 'Repères',
  harbour: 'Port',
  roadside: 'Bord de route',
  farm: 'Ferme',
  beach: 'Plage',
  fauna: 'Animaux et gens',
  riders: 'Cyclistes',
};

/** Kit names by family */
const TREES = /Broadleaf|Pine|Cypress|Parasol|Olive|Poplar|Plane/;
const CROPS = /VineRow|Hedge|Lavender/;

const asGroup = (parts: ModelPart[]) => {
  const group = new THREE.Group();
  for (const part of parts)
    group.add(new THREE.Mesh(part.geometry, part.material));
  return group;
};

export function buildCatalogue(): CatalogueEntry[] {
  const kit = buildKit();
  const entries: CatalogueEntry[] = [];
  for (const [name, model] of kit) {
    const family = TREES.test(name)
      ? 'trees'
      : /Rock/.test(name)
        ? 'rocks'
        : CROPS.test(name)
          ? 'crops'
          : 'plants';
    const hasFar =
      model.far[0]?.geometry !== model.near[0]?.geometry &&
      (TREES.test(name) || CROPS.test(name));
    entries.push({
      id: name,
      family,
      near: () => asGroup(model.near),
      far: hasFar ? () => asGroup(model.far) : undefined,
    });
  }
  // Variants together: Broadleaf 0 to 3, then the cypresses, the pines
  const order = ['trees', 'plants', 'crops', 'rocks'];
  entries.sort(
    (a, b) =>
      order.indexOf(a.family) - order.indexOf(b.family) ||
      a.id.localeCompare(b.id, 'en', { numeric: true }),
  );
  for (const [id, { family, build, far }] of Object.entries({
    ...STRUCTURE_MODELS,
    ...PROP_MODELS,
    ...FAUNA_MODELS,
  }))
    entries.push({ id, family, near: build, far });
  entries.push({
    id: 'Rider',
    family: 'riders',
    near: () => {
      // Built facing +x like on the road; turned to face the camera
      const rider = new RiderModel();
      rider.object.rotation.y = -Math.PI / 2;
      const group = new THREE.Group();
      group.add(rider.object);
      return group;
    },
  });
  return entries;
}

/** Triangles, vertices and size of a model, for the catalogue's sheet */
export function measure(object: THREE.Object3D) {
  let triangles = 0;
  let vertices = 0;
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry as THREE.BufferGeometry;
    const count = geometry.getAttribute('position')?.count ?? 0;
    vertices += count;
    triangles += geometry.index ? geometry.index.count / 3 : count / 3;
  });
  const size = new THREE.Box3()
    .setFromObject(object)
    .getSize(new THREE.Vector3());
  return { triangles: Math.round(triangles), vertices, size };
}

type CatalogueListener = (build: () => CatalogueEntry[]) => void;

/**
 * Hears every edit of a model's code: this module accepts its own hot
 * updates (and those of the kit and the structures it imports), and hands
 * the new builder to whoever listens. Development only.
 */
export function onCatalogueUpdate(listener: CatalogueListener): () => void {
  const hot = import.meta.hot;
  if (!hot) return () => {};
  const listeners: Set<CatalogueListener> = (hot.data.listeners ??= new Set());
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (import.meta.hot)
  import.meta.hot.accept((next) => {
    const listeners: Set<CatalogueListener> | undefined = import.meta.hot?.data
      .listeners;
    if (next && listeners)
      for (const listener of listeners) listener(next.buildCatalogue);
  });
