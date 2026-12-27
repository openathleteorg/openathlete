import {
  EarlyAccessChip,
  FeatureGate,
  LockedPanel,
} from '@/components/supporter-perks/locks';
import { PageTitle } from '@/components/ui/page-title';
import { m } from '@/paraglide/messages';
import { RoutePlannerView } from '@/views/dashboard/route-planner-view';

import { Feature } from '@openathlete/shared';

export function RoutePlannerPage() {
  return (
    <>
      <title>{m.route_plan_title()}</title>
      <FeatureGate
        feature={Feature.TRAINING_ROUTES}
        place="route-planner"
        fallback={
          <div className="mx-auto w-full max-w-3xl space-y-5 p-4 md:p-8">
            <PageTitle desktopOnly>{m.route_plan_title()}</PageTitle>
            <EarlyAccessChip feature={Feature.TRAINING_ROUTES} />
            <LockedPanel
              feature={Feature.TRAINING_ROUTES}
              place="route-planner"
            />
          </div>
        }
      >
        <RoutePlannerView />
      </FeatureGate>
    </>
  );
}
