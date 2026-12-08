import * as THREE from 'three';

import { ROAD_HALF_WIDTH } from '../roads';
import { LANE, poseOnRoute } from '../route-follower';
import type { IslandRoute } from '../routes';
import { islandUniforms } from './shared';

/** A change of step ahead, as the ride wants it drawn */
export interface GateView {
  /** The interval starting there: a gate keeps its key as it moves */
  key: number;
  distanceM: number;
  /** The coming step's zone colour, #rrggbb */
  colour: string;
  /** Its power and length, written on the gate */
  label: string;
}

const WIDTH = ROAD_HALF_WIDTH * 2 + 1.4;
const HEIGHT = 4.4;
/** The top corners cut, a portal's shape, m */
const CUT = 1.1;

/** The gate's outline: up, across the cut corners, down */
function outline(inset: number) {
  const w = WIDTH / 2 - inset;
  const h = HEIGHT - inset;
  const c = CUT;
  const points = [
    [-w, 0],
    [-w, h - c],
    [-w + c, h],
    [w - c, h],
    [w, h - c],
    [w, 0],
  ].map(([x, y]) => new THREE.Vector3(x, y, 0));
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 0; i + 1 < points.length; i += 1)
    path.add(new THREE.LineCurve3(points[i], points[i + 1]));
  return path;
}

/** The light inside the frame: scan lines rising, brighter at its edges */
const CURTAIN = {
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform vec3 uColour;
uniform float uTime;
uniform float uOpacity;
uniform float uFar;
varying vec2 vUv;
void main() {
  float lines = smoothstep(0.55, 1.0, sin((vUv.y * 26.0 - uTime * 3.0) * 3.14159));
  float edge = pow(clamp(max(abs(vUv.x - 0.5) * 2.0, vUv.y), 0.0, 1.0), 6.0);
  // Thicker towards the road: a curtain of light rising from it
  float rise = 1.0 - vUv.y * 0.7;
  // Far off, thicker: a gate is a few pixels wide at 200 m
  float a = (0.05 + lines * 0.07 + edge * 0.35) * rise * uOpacity * (1.0 + uFar * 2.5);
  gl_FragColor = vec4(uColour * a, a);
}`,
};

function labelTexture(text: string, colour: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const c = canvas.getContext('2d')!;
  c.font = '800 88px Geist, "Helvetica Neue", Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // A dark plate behind, outlined in the step's colour: read on any sky
  const width = Math.min(1000, c.measureText(text).width + 90);
  c.fillStyle = 'rgba(5, 12, 52, 0.72)';
  c.strokeStyle = colour;
  c.lineWidth = 6;
  c.beginPath();
  c.roundRect(512 - width / 2, 14, width, 132, 66);
  c.fill();
  c.stroke();
  c.shadowColor = colour;
  c.shadowBlur = 18;
  c.fillStyle = '#ffffff';
  c.fillText(text, 512, 84, 940);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface Built {
  group: THREE.Group;
  shown: number;
  colour: string;
  label: string;
  materials: THREE.Material[];
  curtain: THREE.ShaderMaterial;
  beams: THREE.ShaderMaterial;
  words: THREE.Mesh;
  opacity: number;
}

/**
 * The session's gates on the road ahead: where the rider is projected to
 * change step (see workout/gates.ts), a portal of light across the road in
 * the coming step's colour, its power written over it. Not of the island:
 * light, glowing, scan lines rising through it, a line drawn on the road.
 * Only the rider sees their own; they glide as the projection moves, and
 * the next is reached the moment the step changes.
 */
export class WorkoutGates {
  readonly object = new THREE.Group();
  private readonly gates = new Map<number, Built>();

  constructor(
    private readonly surface: (
      x: number,
      z: number,
      fallback: number,
    ) => number,
  ) {
    this.object.name = 'workout-gates';
  }

  private build(view: GateView): Built {
    const colour = new THREE.Color(view.colour);
    const group = new THREE.Group();
    const glow = (opacity: number) =>
      new THREE.MeshBasicMaterial({
        color: colour.clone().multiplyScalar(2.2),
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
    const frame = glow(0.95);
    const halo = glow(0.25);
    frame.userData.base = 0.95;
    halo.userData.base = 0.25;
    group.add(
      new THREE.Mesh(new THREE.TubeGeometry(outline(0), 60, 0.11, 6), frame),
      new THREE.Mesh(new THREE.TubeGeometry(outline(-0.35), 60, 0.05, 4), halo),
    );
    const curtain = new THREE.ShaderMaterial({
      ...CURTAIN,
      uniforms: {
        uColour: { value: colour },
        uTime: islandUniforms.uTime,
        uOpacity: { value: 1 },
        uFar: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDTH - 0.2, HEIGHT - 0.1),
      curtain,
    );
    sheet.position.y = HEIGHT / 2;
    group.add(sheet);
    // Columns of light rising from both posts: the gate seen from afar
    const beams = new THREE.ShaderMaterial({
      uniforms: {
        uColour: { value: colour },
        uOpacity: { value: 1 },
      },
      vertexShader: CURTAIN.vertexShader,
      fragmentShader: /* glsl */ `
uniform vec3 uColour;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float core = 1.0 - smoothstep(0.0, 0.5, abs(vUv.x - 0.5));
  float a = core * core * pow(max(0.0, 1.0 - vUv.y), 1.6) * 0.55 * uOpacity;
  gl_FragColor = vec4(uColour * a * 1.6, a);
}`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    for (const side of [-1, 1])
      for (const turn of [0, Math.PI / 2]) {
        const beam = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 22), beams);
        beam.position.set((side * WIDTH) / 2, 11, 0);
        beam.rotation.y = turn;
        group.add(beam);
      }
    // The line on the road, glowing
    const line = glow(0.8);
    line.userData.base = 0.8;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, 0.35), line);
    strip.rotation.x = -Math.PI / 2;
    strip.position.y = 0.12;
    group.add(strip);
    // The step's power, over the gate
    const text = new THREE.MeshBasicMaterial({
      map: labelTexture(view.label, view.colour),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    text.userData.base = 1;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 0.875), text);
    label.position.y = HEIGHT + 0.75;
    // The gate faces the way the rider goes: the words turned to them
    label.rotation.y = Math.PI;
    group.add(label);
    group.renderOrder = 3;
    group.traverse((child) => {
      child.renderOrder = 3;
      child.frustumCulled = false;
    });
    this.object.add(group);
    return {
      group,
      shown: view.distanceM,
      colour: view.colour,
      label: view.label,
      materials: [frame, halo, line, text],
      curtain,
      beams,
      words: label,
      opacity: 0,
    };
  }

  private drop(key: number) {
    const built = this.gates.get(key);
    if (!built) return;
    this.object.remove(built.group);
    built.group.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    for (const material of built.materials) {
      (material as THREE.MeshBasicMaterial).map?.dispose();
      material.dispose();
    }
    built.curtain.dispose();
    built.beams.dispose();
    this.gates.delete(key);
  }

  update(
    route: IslandRoute,
    views: GateView[],
    playerDistance: number,
    dtS: number,
  ) {
    const wanted = new Set(views.map((view) => view.key));
    for (const key of [...this.gates.keys()])
      if (!wanted.has(key)) this.drop(key);
    for (const view of views) {
      let built = this.gates.get(view.key);
      if (
        built &&
        (built.label !== view.label || built.colour !== view.colour)
      ) {
        this.drop(view.key);
        built = undefined;
      }
      built ??= this.build(view);
      this.gates.set(view.key, built);
      // Gliding to where the projection moved it, not jumping
      built.shown +=
        (view.distanceM - built.shown) * (1 - Math.exp(-dtS * 1.5));
      // Never behind the rider: it waits on the line to be crossed
      built.shown = Math.max(built.shown, playerDistance + 0.5);
      const ahead = built.shown - playerDistance;
      // Coming out of the haze far off, gone through once passed
      const want = Math.min(1, Math.max(0, (1500 - ahead) / 400));
      built.opacity += (want - built.opacity) * (1 - Math.exp(-dtS * 2));
      built.curtain.uniforms.uOpacity.value = built.opacity;
      built.curtain.uniforms.uFar.value = Math.min(1, ahead / 200);
      built.beams.uniforms.uOpacity.value = built.opacity;
      // The words as large on the screen near or far, up to three times
      const grow = Math.min(3, Math.max(1, ahead / 45));
      built.words.scale.setScalar(grow);
      built.words.position.y = HEIGHT + 0.75 * grow;
      for (const material of built.materials)
        material.opacity = (material.userData.base as number) * built.opacity;
      built.group.visible = built.opacity > 0.01;
      const pose = poseOnRoute(route, built.shown);
      // Across the whole road: its middle, left of the riding line
      const x = pose.x + Math.sin(pose.heading) * LANE;
      const z = pose.z - Math.cos(pose.heading) * LANE;
      built.group.position.set(x, this.surface(x, z, pose.y), z);
      built.group.rotation.y = Math.atan2(
        Math.cos(pose.heading),
        Math.sin(pose.heading),
      );
    }
  }

  dispose() {
    for (const key of [...this.gates.keys()]) this.drop(key);
  }
}
