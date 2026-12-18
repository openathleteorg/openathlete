import * as THREE from 'three';

import type { IslandData } from '../island-data';
import type { IslandRenderer } from '../render/island-renderer';

/**
 * A capture of the explorer's view for a review of the map: the picture
 * without the panels, and everything known of the spot, saved by the dev
 * server (see scripts/world-capture-plugin.ts). What the crosshair points
 * at is described too: a reviewer reads what the player was looking at.
 */
export interface CaptureContext {
  renderer: IslandRenderer;
  island: IslandData;
  canvas: HTMLCanvasElement;
  mode: 'fly' | 'ride';
  route: { id: string; distanceM: number } | null;
  hour: number;
  options: unknown;
  note: string;
  /** What the shadows and the detail centre on: the rider, or the ground below */
  focus: THREE.Vector3;
}

const round = (value: number, digits = 2) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

/** All the land and the roads know of a point */
function spot(island: IslandData, x: number, z: number) {
  const { ground, land } = island;
  const probe = ground.probe(x, z);
  const road = ground.nearestRoad(x, z);
  const slope = land.slope(x, z);
  const cover = land.cover(x, z, probe.height, slope);
  const field = land.cropAt(x, z, probe.road, probe.stream);
  // The nearest roads by name, within 40 m
  const roads = island.roads
    .map((r) => {
      let best = Infinity;
      let at = 0;
      for (let k = 0; k < r.xs.length; k += 1) {
        const d = Math.hypot(r.xs[k] - x, r.zs[k] - z);
        if (d < best) {
          best = d;
          at = k;
        }
      }
      return {
        id: r.edge.id,
        distanceM: round(best, 1),
        alongM: round(r.distances[at], 0),
        roadY: round(r.ys[at]),
      };
    })
    .filter((r) => r.distanceM < 40)
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, 3);
  const crossings = island.crossings
    .filter((c) => Math.hypot(c.x - x, c.z - z) < 60)
    .map((c) => ({
      kind: c.kind,
      x: round(c.x, 1),
      z: round(c.z, 1),
      roadY: round(c.y),
      bed: round(c.bed),
      width: round(c.width, 1),
    }));
  return {
    x: round(x, 1),
    z: round(z, 1),
    groundY: round(probe.height),
    roadDistanceM: road ? round(road.distance) : null,
    roadSurfaceY: road ? round(road.height) : null,
    stream: probe.stream
      ? {
          distanceM: round(probe.stream.distance),
          bed: round(probe.stream.bed),
          width: round(probe.stream.width, 1),
        }
      : null,
    onPad: ground.onPad(x, z),
    slope: round(slope, 3),
    villageReach: round(land.villageReach(x, z)),
    cover: {
      wood: round(cover.wood),
      trees: cover.trees,
      scrub: round(cover.scrub),
      rock: round(cover.rock),
      alpine: round(cover.alpine),
      sand: round(cover.sand),
    },
    crop: field.crop,
    roads,
    crossings,
  };
}

/** Takes the capture and sends it to the dev server; resolves to its file */
export async function capture(context: CaptureContext): Promise<string> {
  const { renderer, island, canvas } = context;
  const camera = renderer.camera;
  // What the crosshair, the screen's centre, points at
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hit = ray
    .intersectObjects(renderer.scene.children, true)
    .find((h) => h.object.visible && h.object.name !== 'sky');
  const direction = new THREE.Vector3();
  camera.getWorldDirection(direction);
  const look = camera.position.clone().addScaledVector(direction, 20);
  // Drawn now, read now: the canvas keeps no picture between frames
  renderer.render(0, context.focus);
  const image = canvas.toDataURL('image/png');
  const info = {
    takenAt: new Date().toISOString(),
    note: context.note,
    mode: context.mode,
    route: context.route,
    hour: context.hour,
    camera: {
      position: camera.position.toArray().map((v) => round(v)),
      look: look.toArray().map((v) => round(v)),
      fov: round(camera.fov, 1),
      heightAboveGroundM: round(
        camera.position.y -
          renderer.ground(camera.position.x, camera.position.z),
      ),
    },
    // To come back: window.__islandExplorer({ position, look })
    revisit: {
      position: camera.position.toArray().map((v) => round(v)),
      look: look.toArray().map((v) => round(v)),
    },
    underCamera: spot(island, camera.position.x, camera.position.z),
    crosshair: hit
      ? {
          object: hit.object.name || hit.object.type,
          parent: hit.object.parent?.name ?? null,
          distanceM: round(hit.distance, 1),
          point: hit.point.toArray().map((v) => round(v)),
          spot: spot(island, hit.point.x, hit.point.z),
        }
      : null,
    stats: renderer.stats(),
    options: context.options,
    viewport: [canvas.width, canvas.height],
  };
  const response = await fetch('/__world-capture', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ image, info }),
  });
  if (!response.ok) throw new Error(await response.text());
  const { saved } = (await response.json()) as { saved: string };
  return saved;
}
