import { LoadingScreen } from '@/components/loading-screen';
import { AuthGuard } from '@/guards';
import { Suspense, lazy } from 'react';
import type { RouteObject } from 'react-router-dom';

import { WORLD_PATH } from '../paths';

// Its own chunk: the rest of the app never downloads the world
const WorldPage = lazy(() =>
  import('@/world/world-page').then((module) => ({
    default: module.WorldPage,
  })),
);

/** World takes the whole screen, like the session player */
export const worldRoutes: RouteObject[] = [
  {
    path: WORLD_PATH,
    element: (
      <AuthGuard>
        <Suspense fallback={<LoadingScreen />}>
          <WorldPage />
        </Suspense>
      </AuthGuard>
    ),
  },
];
