import { useGetLatestMetricsQuery } from '@/api/metric';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { Suspense, lazy, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { METRIC_TYPE } from '@openathlete/shared';

import { riderSetup } from './ride/ride-sim';
import { prototypeLoop } from './route/route';
import { PairingScreen } from './ui/pairing-screen';
import { RideScreen } from './ui/ride-screen';
import './world.css';

// Statically false in production builds: the panel and the virtual devices
// are left out of the bundle
const DevPanel = import.meta.env.DEV
  ? lazy(() => import('./dev/dev-panel'))
  : null;

/** OpenAthlete World: pair the sensors, then ride */
export function WorldPage() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<'pairing' | 'riding'>('pairing');
  const { data: latest } = useGetLatestMetricsQuery();
  const weight = latest?.[METRIC_TYPE.WEIGHT]?.value ?? null;
  const rider = useMemo(() => riderSetup(weight), [weight]);
  const route = useMemo(() => prototypeLoop(), []);

  const exit = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(getPath(['dashboard', 'calendar']), { replace: true });
  };

  return (
    <div className="world-root dark">
      <title>{m.world_title()}</title>
      {phase === 'pairing' ? (
        <PairingScreen onRide={() => setPhase('riding')} onExit={exit} />
      ) : (
        <RideScreen
          route={route}
          rider={rider}
          onEnd={() => setPhase('pairing')}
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
