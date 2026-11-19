import { type RefObject, useEffect, useState } from 'react';

import {
  type IslandData,
  type IslandStage,
  loadIsland,
} from './island/island-data';
import {
  IslandRenderer,
  type RenderOptions,
} from './island/render/island-renderer';
import { buildKit } from './island/render/kit';
import type { IslandRoute } from './island/routes';
import { prepareDetail } from './rider/detail';
import type { WorldView } from './scene/world-view';
import {
  type Light,
  type Quality,
  SUN,
  defaultQuality,
  getSettings,
  updateSettings,
} from './settings';

/** What the loading screen tells: the island's stages, then the GPU's */
export type LoadingStage = IslandStage;
export const LOADING_STAGES: LoadingStage[] = [
  'road',
  'hills',
  'trees',
  'tyres',
];

/** The island, loaded once for the page, with the stage it is at */
export function useIsland() {
  const [stage, setStage] = useState<LoadingStage>('road');
  const [island, setIsland] = useState<IslandData | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadIsland(undefined, (next) => !cancelled && setStage(next)).then(
      (data) => {
        if (cancelled) return;
        setStage('tyres');
        setIsland(data);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return { island, stage };
}

/** What each quality spends on the GPU */
const QUALITY: Record<Quality, Partial<RenderOptions>> = {
  eco: { pixelRatio: 1, shadows: false, post: false, grass: false, riders: 4 },
  standard: { pixelRatio: 1.5, shadows: true, post: true, riders: 10 },
  high: { pixelRatio: 2, shadows: true, post: true, riders: 14 },
};

/**
 * The island's renderer on the page's canvas, for every screen: the hub and
 * the pairing show the world too. Rebuilt when the quality changes; null
 * when WebGL is missing, and the screens go on over the plain background.
 */
export function useWorldRenderer(
  canvas: RefObject<HTMLCanvasElement | null>,
  island: IslandData | null,
  quality: Quality | null,
  route: IslandRoute | null,
) {
  const [renderer, setRenderer] = useState<IslandRenderer | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (quality === null) updateSettings({ quality: defaultQuality() });
  }, [quality]);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !island || quality === null) return;
    let instance: IslandRenderer | null = null;
    let observer: ResizeObserver | null = null;
    let cancelled = false;
    // The rider's meshes are reduced as they are built: the simplifier
    // loads first (it never fails the world: without it they come whole)
    void prepareDetail().then(() => {
      if (cancelled) return;
      try {
        instance = new IslandRenderer(
          element,
          island,
          buildKit(),
          getSettings().look,
        );
      } catch {
        setFailed(true);
        return;
      }
      const made = instance;
      made.setOptions(QUALITY[quality]);
      const sun = SUN[getSettings().light];
      made.setSun(sun.azimuth, sun.elevation);
      const resize = () =>
        made.setSize(element.clientWidth, element.clientHeight);
      resize();
      observer = new ResizeObserver(resize);
      observer.observe(element);
      setRenderer(made);
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      setRenderer(null);
      instance?.dispose();
    };
  }, [canvas, island, quality]);

  useEffect(() => {
    if (renderer && route) renderer.setRoute(route);
  }, [renderer, route]);

  return { renderer, ready: renderer !== null || failed };
}

/** The sun follows the light setting, live */
export function useLight(renderer: IslandRenderer | null, light: Light) {
  useEffect(() => {
    if (!renderer) return;
    renderer.setSun(SUN[light].azimuth, SUN[light].elevation);
  }, [renderer, light]);
}

/** The rider waits at the start while the camera circles: hub, pairing */
export function useIdleCamera(renderer: WorldView | null, active: boolean) {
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
