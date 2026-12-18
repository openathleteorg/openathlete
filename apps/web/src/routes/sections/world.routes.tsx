import { FeaturePaywallProvider } from '@/components/supporter-perks/feature-paywall-context';
import { AuthGuard } from '@/guards';
import { useWorldEntry } from '@/world/brand/use-world-entry';
import { WorldErrorBoundary } from '@/world/brand/world-error';
import { WorldFallback } from '@/world/brand/world-fallback';
import { type ReactNode, Suspense, lazy } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';

import { WORLD_PATH } from '../paths';

// Its own chunk: the rest of the app never downloads the world
// Its own small chunk too: only who meets the lock downloads its picture
const WorldLocked = lazy(() => import('@/world/brand/world-locked'));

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

/**
 * World's door: shut on phones, tablets and in the apps (a link kept from
 * a computer leads home), locked with its paywall for who may not ride yet
 */
function WorldDoor({ children }: { children: ReactNode }) {
  const entry = useWorldEntry();
  if (!entry.shown) return <Navigate to="/" replace />;
  // The rights are the API's to say: no world flashing before a lock
  if (entry.isLoading) return <WorldFallback />;
  // Outside the dashboard, whose paywall this is: the door brings its own
  if (entry.locked)
    return (
      <FeaturePaywallProvider>
        <Suspense fallback={<WorldFallback />}>
          <WorldLocked />
        </Suspense>
      </FeaturePaywallProvider>
    );
  return <>{children}</>;
}

/** World takes the whole screen, like the session player */
export const worldRoutes: RouteObject[] = [
  {
    path: WORLD_PATH,
    element: (
      <AuthGuard>
        <WorldDoor>
          <WorldErrorBoundary>
            <Suspense fallback={<WorldFallback />}>
              <WorldPage />
            </Suspense>
          </WorldErrorBoundary>
        </WorldDoor>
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
