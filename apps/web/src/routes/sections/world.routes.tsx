import { AuthGuard } from '@/guards';
import { WorldFallback } from '@/world/brand/world-fallback';
import { Suspense, lazy } from 'react';
import type { RouteObject } from 'react-router-dom';

import { WORLD_PATH } from '../paths';

// Its own chunk: the rest of the app never downloads the world
const WorldPage = lazy(() =>
  import('@/world/world-page').then((module) => ({
    default: module.WorldPage,
  })),
);

// Development builds only: statically false in production, so the explorer and
// the island it draws are left out of the bundle
const IslandExplorer = import.meta.env.DEV
  ? lazy(() => import('@/world/island/explorer/island-explorer'))
  : null;

const ModelCatalogue = import.meta.env.DEV
  ? lazy(() => import('@/world/island/explorer/model-catalogue'))
  : null;

const Garage = import.meta.env.DEV
  ? lazy(() => import('@/world/rider/garage'))
  : null;

/** World takes the whole screen, like the session player */
export const worldRoutes: RouteObject[] = [
  {
    path: WORLD_PATH,
    element: (
      <AuthGuard>
        <Suspense fallback={<WorldFallback />}>
          <WorldPage />
        </Suspense>
      </AuthGuard>
    ),
  },
  ...(IslandExplorer
    ? [
        {
          path: `${WORLD_PATH}/explorer`,
          element: (
            <Suspense fallback={<WorldFallback />}>
              <IslandExplorer />
            </Suspense>
          ),
        },
      ]
    : []),
  ...(ModelCatalogue
    ? [
        {
          path: `${WORLD_PATH}/catalogue`,
          element: (
            <Suspense fallback={<WorldFallback />}>
              <ModelCatalogue />
            </Suspense>
          ),
        },
      ]
    : []),
  ...(Garage
    ? [
        {
          path: `${WORLD_PATH}/garage`,
          element: (
            <Suspense fallback={<WorldFallback />}>
              <Garage />
            </Suspense>
          ),
        },
      ]
    : []),
];
