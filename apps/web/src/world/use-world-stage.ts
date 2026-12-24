import { reportError } from '@/utils/error-monitoring';
import { type RefObject, useEffect, useRef, useState } from 'react';

import {
  type IslandData,
  type IslandStage,
  type RoadLine,
  loadIslandOffPage,
  loadRoutes,
} from './island/island-data';
import {
  IslandRenderer,
  type RenderOptions,
} from './island/render/island-renderer';
import { buildKit } from './island/render/kit';
import type { IslandRoute } from './island/routes';
import { breath } from './pace';
import { type Detail, prepareDetail } from './rider/detail';
import type { RiderLook } from './rider/look';
import { lookReady } from './rider/model-builder';
import { prewarmModels, rideModelsReady } from './rider/prewarm';
import type { WorldView } from './scene/world-view';
import {
  type Light,
  type Quality,
  SUN,
  defaultQuality,
  getSettings,
  updateSettings,
} from './settings';
import { ShowcaseStage } from './showcase/showcase-stage';

/** What the loading screen tells: the island's stages, then the GPU's */
export type LoadingStage = IslandStage;
export const LOADING_STAGES: LoadingStage[] = [
  'road',
  'hills',
  'trees',
  'tyres',
];

/** The routes alone: the hub's list, and a ride without the 3D world */
export function useRoutes() {
  const [routes, setRoutes] = useState<{
    routes: IslandRoute[];
    roads: RoadLine[];
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadRoutes().then((data) => !cancelled && setRoutes(data));
    return () => {
      cancelled = true;
    };
  }, []);
  return routes;
}

/**
 * The island, loaded once for the page when it is wanted (not for a ride
 * without the 3D world), with the stage it is at
 */
export function useIsland(wanted: boolean) {
  const [stage, setStage] = useState<LoadingStage>('road');
  const [island, setIsland] = useState<IslandData | null>(null);
  useEffect(() => {
    if (!wanted || island) return;
    let cancelled = false;
    void loadIslandOffPage(
      undefined,
      (next) => !cancelled && setStage(next),
    ).then((data) => {
      if (cancelled) return;
      setStage('tyres');
      setIsland(data);
    });
    return () => {
      cancelled = true;
    };
  }, [wanted, island]);
  return { island, stage };
}

declare global {
  interface Window {
    /** Development only: the draws and triangles of the last frame */
    __worldStats?: () => Record<string, number>;
  }
}

/** What each quality spends on the GPU */
const QUALITY: Record<Quality, Partial<RenderOptions>> = {
  // No world drawn at all: never used to build one
  flat: { pixelRatio: 1, shadows: false, post: false, grass: false, riders: 0 },
  eco: {
    pixelRatio: 1,
    shadows: false,
    post: false,
    grass: false,
    riders: 4,
    reach: 0.6,
  },
  standard: { pixelRatio: 1.5, shadows: true, post: true, riders: 10 },
  high: { pixelRatio: 2, shadows: true, post: true, riders: 14 },
};

/**
 * A canvas whose WebGL context the browser took back (the tab slept, the
 * graphics driver restarted, the memory ran out): the picture is frozen
 * for good unless everything is built again. The world goes on without 3D
 * instead, the ride untouched.
 */
function useContextLoss(
  canvas: RefObject<HTMLCanvasElement | null>,
  broken: RefObject<(() => void) | undefined>,
) {
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const lost = (event: Event) => {
      event.preventDefault();
      reportError(new Error('World: WebGL context lost'));
      broken.current?.();
    };
    element.addEventListener('webglcontextlost', lost);
    return () => element.removeEventListener('webglcontextlost', lost);
  });
}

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
  /** The 3D cannot be drawn (no WebGL, or its context lost): go on without */
  onBroken?: () => void,
) {
  const [renderer, setRenderer] = useState<IslandRenderer | null>(null);
  const [failed, setFailed] = useState(false);
  const broken = useRef(onBroken);
  broken.current = onBroken;
  useContextLoss(canvas, broken);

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
    // loads first (it never fails the world: without it they come whole).
    // The models the ride draws are made off the page (see
    // model-builder.ts): by now most are, the menu was open meanwhile.
    // Two frames first: the loading screen is on the screen before the
    // build begins (in short turns: its bar and its words go on)
    const painted = () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    const look = getSettings().look;
    void Promise.all([
      prepareDetail(),
      lookReady(look, 'high'),
      rideModelsReady(look),
      painted(),
    ]).then(async () => {
      if (cancelled) return;
      let made: IslandRenderer;
      try {
        const kit = buildKit();
        await breath();
        made = await IslandRenderer.create(
          element,
          island,
          kit,
          getSettings().look,
          QUALITY[quality],
        );
      } catch (error) {
        reportError(error);
        setFailed(true);
        broken.current?.();
        return;
      }
      // Left while it was being built
      if (cancelled) return made.dispose();
      instance = made;
      const sun = SUN[getSettings().light];
      made.setSun(sun.azimuth, sun.elevation);
      const resize = () =>
        made.setSize(element.clientWidth, element.clientHeight);
      resize();
      observer = new ResizeObserver(resize);
      observer.observe(element);
      // Everything compiled and on the GPU behind the loading screen: the
      // ride's first seconds would stutter with it
      if (route) await made.warm(route);
      if (cancelled) return;
      // Development: what a frame costs, for a script to read
      if (import.meta.env.DEV) {
        window.__worldStats = () => ({ ...made.stats(), fps: made.fps });
        // For scripted reviews of the world, as the menu's has
        (window as { __world?: IslandRenderer }).__world = made;
      }
      setRenderer(made);
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      setRenderer(null);
      instance?.dispose();
    };
    // The route is set on its own below: a new one needs no new renderer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, island, quality]);

  useEffect(() => {
    if (renderer && route) renderer.setRoute(route);
  }, [renderer, route]);

  return { renderer, ready: renderer !== null || failed };
}

/**
 * The menu's own small world: on its canvas while the rider is not riding,
 * gone during the ride. Null when WebGL is missing: the menu goes on over
 * the plain background
 */
export function useShowcase(
  canvas: RefObject<HTMLCanvasElement | null>,
  quality: Quality | null,
  look: RiderLook,
  active: boolean,
  /** The 3D cannot be drawn (no WebGL, or its context lost): go on without */
  onBroken?: () => void,
) {
  const [stage, setStage] = useState<ShowcaseStage | null>(null);
  const [failed, setFailed] = useState(false);
  const broken = useRef(onBroken);
  broken.current = onBroken;
  useContextLoss(canvas, broken);
  useEffect(() => {
    const element = canvas.current;
    if (!element || quality === null || !active) return;
    let instance: ShowcaseStage | null = null;
    let observer: ResizeObserver | null = null;
    let cancelled = false;
    // The rider and the bike are sculpted off the page, the loading screen
    // alive meanwhile; the stage then only has to put them together
    const first = getSettings().look;
    void Promise.all([prepareDetail(), lookReady(first, 'high')]).then(
      async () => {
        if (cancelled) return;
        let made: ShowcaseStage;
        try {
          made = await ShowcaseStage.create(
            element,
            first,
            quality === 'high' ? 2 : quality === 'standard' ? 1.5 : 1,
          );
        } catch (error) {
          reportError(error);
          setFailed(true);
          broken.current?.();
          return;
        }
        // Left while it was being built
        if (cancelled) return made.dispose();
        instance = made;
        const sun = SUN[getSettings().light];
        made.setSun(sun.azimuth, sun.elevation);
        const resize = () =>
          made.setSize(element.clientWidth, element.clientHeight);
        resize();
        observer = new ResizeObserver(resize);
        observer.observe(element);
        // Its shaders compiled and its meshes on the GPU behind the loading
        // screen: the menu's first frames would stall on them
        await made.warm();
        if (cancelled) return;
        setStage(made);
        // For scripted reviews of the menu's world
        if (import.meta.env.DEV)
          (window as { __showcase?: ShowcaseStage }).__showcase = made;
      },
    );
    return () => {
      cancelled = true;
      observer?.disconnect();
      setStage(null);
      instance?.dispose();
    };
  }, [canvas, quality, active]);
  useLook(stage, look, 'high');
  // The ride's models, made off the page while the menu is looked at
  useEffect(() => {
    if (!stage) return;
    return prewarmModels(look);
  }, [stage, look]);
  return { stage, ready: stage !== null || failed };
}

/**
 * The rider dressed as chosen, live: the new look's models are made off
 * the page first, then put on, so trying a helmet on never holds the menu
 */
export function useLook(
  view: { setLook(look: RiderLook): void } | null,
  look: RiderLook,
  detail: Detail,
) {
  useEffect(() => {
    if (!view) return;
    let cancelled = false;
    void lookReady(look, detail).then(() => {
      if (!cancelled) view.setLook(look);
    });
    return () => {
      cancelled = true;
    };
  }, [view, look, detail]);
}

/** The sun follows the light setting, live */
export function useLight(
  renderer: { setSun(azimuth: number, elevation: number): void } | null,
  light: Light,
) {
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
