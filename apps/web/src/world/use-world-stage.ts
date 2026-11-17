import { type RefObject, useEffect, useState } from 'react';

import type { Route } from './route/route';
import {
  type WorldData,
  type WorldStage,
  generateWorldStages,
} from './scene/world-data';
import { WorldRenderer } from './scene/world-renderer';
import {
  type Quality,
  defaultQuality,
  getSettings,
  updateSettings,
} from './settings';

/** What the loading screen tells: the world's stages, then the GPU's */
export type LoadingStage = WorldStage | 'tyres';
export const LOADING_STAGES: LoadingStage[] = [
  'road',
  'hills',
  'trees',
  'tyres',
];

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Generates the world a stage per frame, so the loading screen can say
 * what is being built while it is.
 */
export function useWorldData(route: Route, seed: number) {
  const [stage, setStage] = useState<LoadingStage>('road');
  const [world, setWorld] = useState<WorldData | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const stages = generateWorldStages(route, seed);
      for (;;) {
        const step = stages.next();
        if (cancelled) return;
        if (step.done) {
          setStage('tyres');
          await nextFrame();
          if (!cancelled) setWorld(step.value);
          return;
        }
        setStage(step.value);
        // Paint the new message before the stage's work blocks the thread
        await nextFrame();
        await nextFrame();
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [route, seed]);

  return { world, stage };
}

/**
 * The WebGL renderer on the page's canvas, for every screen: the hub and the
 * pairing show the world too. Rebuilt when the quality changes; null when
 * WebGL is missing, and the screens go on over the plain background.
 */
export function useWorldRenderer(
  canvas: RefObject<HTMLCanvasElement | null>,
  world: WorldData | null,
  quality: Quality | null,
) {
  const [renderer, setRenderer] = useState<WorldRenderer | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (quality === null) updateSettings({ quality: defaultQuality() });
  }, [quality]);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !world || quality === null) return;
    let instance: WorldRenderer;
    try {
      instance = new WorldRenderer(element, world, {
        quality,
        jersey: getSettings().jersey,
      });
    } catch {
      setFailed(true);
      return;
    }
    const resize = () =>
      instance.setSize(element.clientWidth, element.clientHeight);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    setRenderer(instance);
    return () => {
      observer.disconnect();
      setRenderer(null);
      instance.dispose();
    };
  }, [canvas, world, quality]);

  return { renderer, ready: renderer !== null || failed };
}

/** The rider waits at the start while the camera circles: hub, pairing */
export function useIdleCamera(renderer: WorldRenderer | null, active: boolean) {
  useEffect(() => {
    if (!renderer || !active) return;
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      renderer.idle(reduced ? 0 : Math.min(0.1, (now - last) / 1000), 0);
      last = now;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [renderer, active]);
}
