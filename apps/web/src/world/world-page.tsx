import { useGetLatestMetricsQuery } from '@/api/metric';
import { LoadingScreen } from '@/components/loading-screen';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { Suspense, lazy, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { METRIC_TYPE } from '@openathlete/shared';

import type { RideRecord } from './record/recorder';
import { riderSetup } from './ride/ride-sim';
import { prototypeLoop } from './route/route';
import { generateWorld } from './scene/world-data';
import { PairingScreen } from './ui/pairing-screen';
import { RideScreen } from './ui/ride-screen';
import { RideSummary } from './ui/ride-summary';
import { useWorldWorkout } from './use-world-workout';
import './world.css';

// Statically false in production builds: the panel and the virtual devices
// are left out of the bundle
const DevPanel = import.meta.env.DEV
  ? lazy(() => import('./dev/dev-panel'))
  : null;

const WORLD_SEED = 20261117;

/** OpenAthlete World: pair the sensors, then ride */
export function WorldPage() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<'pairing' | 'riding' | 'summary'>(
    'pairing',
  );
  const [record, setRecord] = useState<RideRecord | null>(null);
  const { data: latest } = useGetLatestMetricsQuery();
  const weight = latest?.[METRIC_TYPE.WEIGHT]?.value ?? null;
  const rider = useMemo(() => riderSetup(weight), [weight]);
  const route = useMemo(() => prototypeLoop(), []);
  /** The same seed for everyone: the same world on every screen */
  const world = useMemo(() => generateWorld(route, WORLD_SEED), [route]);
  const [params] = useSearchParams();
  const eventParam = Number(params.get('event'));
  const eventId =
    Number.isInteger(eventParam) && eventParam > 0 ? eventParam : null;
  const { workout, isLoading } = useWorldWorkout(eventId);

  const exit = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(getPath(['dashboard', 'calendar']), { replace: true });
  };

  return (
    <div className="world-root dark">
      <title>{m.world_title()}</title>
      {isLoading ? (
        <LoadingScreen />
      ) : phase === 'pairing' ? (
        <PairingScreen
          workout={workout}
          requestedWorkout={eventId !== null}
          onRide={() => setPhase('riding')}
          onExit={exit}
        />
      ) : phase === 'summary' && record ? (
        <RideSummary
          record={record}
          workout={workout}
          onDiscard={() => {
            setRecord(null);
            setPhase('pairing');
          }}
        />
      ) : (
        <RideScreen
          route={route}
          world={world}
          rider={rider}
          workout={workout}
          onEnd={(finished) => {
            setRecord(finished);
            setPhase('summary');
          }}
        />
      )}
      {DevPanel && (
        <Suspense fallback={null}>
          <DevPanel />
        </Suspense>
      )}
    </div>
  );
}
