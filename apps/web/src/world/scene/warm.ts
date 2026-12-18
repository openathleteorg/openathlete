import * as THREE from 'three';

import { breath } from '../pace';

/** Vertices sent to the GPU between two frames, about */
const BATCH = 150_000;

/** A piece's vertices: what its first frame has to send */
function weight(piece: THREE.Object3D) {
  let vertices = 0;
  piece.traverse((child) => {
    if (child instanceof THREE.Mesh)
      vertices += child.geometry.getAttribute('position')?.count ?? 0;
  });
  return vertices;
}

/**
 * A scene's first picture, drawn a piece at a time. Drawn at once, the
 * first frame compiles every shader and sends every mesh to the GPU in
 * one go: most of a second during which the page stands still. Here each
 * shader is compiled first, without holding the page, then the scene's
 * pieces are shown in turn, a frame drawn every so many vertices: the
 * same work, in turns short enough for the loading screen to go on over
 * it.
 *
 * `draw` draws a frame; `gone` tells the scene was disposed of meanwhile.
 */
export async function warmScene(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  draw: () => void,
  gone: () => boolean,
) {
  // Every shader at once, the GPU's compiler working beside the page
  try {
    await renderer.compileAsync(scene, camera);
  } catch {
    // Compiled as they are first drawn instead
  }
  if (gone()) return;
  const pieces = scene.children.filter(
    (child) => child.visible && !(child instanceof THREE.Light),
  );
  for (const piece of pieces) piece.visible = false;
  try {
    let pending = 0;
    for (const [i, piece] of pieces.entries()) {
      piece.visible = true;
      pending += weight(piece);
      // A frame once enough is new to be worth one: a frame has a cost of
      // its own, and most pieces are a few posts and signs
      if (pending < BATCH && i + 1 < pieces.length) continue;
      pending = 0;
      draw();
      await breath();
      if (gone()) return;
    }
  } finally {
    for (const piece of pieces) piece.visible = true;
  }
}
