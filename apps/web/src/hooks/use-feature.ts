import { useCurrentSubscription } from '@/api/subscription';
import { type PurchaseChannel, purchaseChannel } from '@/utils/capacitor';

import {
  FEATURES,
  Feature,
  FeatureAccessDto,
  FeatureAccessReason,
} from '@openathlete/shared';

export interface FeatureState {
  /** The user may use the feature now */
  available: boolean;
  /** Shown with a lock: the user may discover it and open the paywall */
  locked: boolean;
  /** Not shown at all: a build that sells nothing, or a `hidden` teaser */
  hidden: boolean;
  /** Supporters only until availableToAllOn */
  earlyAccess: boolean;
  reason: FeatureAccessReason | null;
  availableToAllOn: string | null;
  isLoading: boolean;
}

/**
 * What an answer of the API means in this build. A build shows a lock only
 * for what it can sell: the Android app without Google Play sells nothing,
 * and the stores sell Supporter, not the Coach plans that open the coach
 * tools. Nothing there points to a payment elsewhere
 */
export function featureState(
  feature: Feature,
  access: FeatureAccessDto | undefined,
  channel: PurchaseChannel,
  isLoading = false,
): FeatureState {
  const available = access?.available ?? true;
  const needsCoachPlan =
    FEATURES[feature].perk === 'coachTools' && access?.reason === 'locked';
  const hidden =
    !available &&
    (FEATURES[feature].teaser === 'hidden' ||
      channel === null ||
      (needsCoachPlan && channel !== 'stripe'));

  return {
    available,
    locked: !available && !hidden,
    hidden,
    earlyAccess: access?.reason === 'early-access',
    reason: access?.reason ?? null,
    availableToAllOn: access?.availableToAllOn ?? null,
    isLoading,
  };
}

/**
 * What the user may do with a feature of FEATURES, as the API decided it
 * (its clock, the user's rights, billing). Until the answer arrives the
 * feature counts as available: the API refuses what it must, and nobody
 * sees a lock flash on an instance that locks nothing.
 */
export function useFeature(feature: Feature): FeatureState {
  const { data, isLoading } = useCurrentSubscription();
  return featureState(
    feature,
    data?.features?.[feature],
    purchaseChannel(),
    isLoading,
  );
}
