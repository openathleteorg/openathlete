import {
  EarlyAccessChip,
  FeatureGate,
} from '@/components/supporter-perks/locks';
import {
  AppliedPlansPanel,
  PlanLibraryPanel,
} from '@/components/training-plans';
import { PageTitle } from '@/components/ui/page-title';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';

import { Feature } from '@openathlete/shared';

/** The library of training plans, and the plans now on a calendar */
export function TrainingPlansView() {
  const { hidden } = useFeature(Feature.TRAINING_PLANS);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4 md:p-8">
      <PageTitle desktopOnly>{m.training_plans()}</PageTitle>
      {/* A build that sells nothing says nothing of the library */}
      {hidden ? (
        <AppliedPlansPanel />
      ) : (
        <Tabs defaultValue="library" className="gap-4">
          <TabsList>
            <TabsTrigger value="library">
              {m.training_plans_library()}
            </TabsTrigger>
            <TabsTrigger value="applied">
              {m.training_plans_applied()}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="library">
            <EarlyAccessChip
              feature={Feature.TRAINING_PLANS}
              className="mb-3"
            />
            <FeatureGate
              feature={Feature.TRAINING_PLANS}
              place="training-plans"
            >
              <PlanLibraryPanel />
            </FeatureGate>
          </TabsContent>
          <TabsContent value="applied">
            <AppliedPlansPanel />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
