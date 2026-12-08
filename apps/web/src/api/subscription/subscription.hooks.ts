import { activeSupporterTransactions, buySupporter } from '@/utils/app-store';
import type { StoreChannel } from '@/utils/capacitor';
import {
  activeSupporterPurchaseTokens,
  buySupporter as buySupporterOnPlay,
} from '@/utils/play-store';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  CreateCheckoutSessionDto,
  Feature,
  UpdateSupporterWallDto,
} from '@openathlete/shared';

import { SubscriptionAPI } from './subscription.api';
import { subscriptionKeys } from './subscription.keys';

export function useCurrentSubscription({ enabled = true } = {}) {
  return useQuery({
    queryKey: subscriptionKeys.current(),
    queryFn: () => SubscriptionAPI.getCurrentSubscription(),
    enabled,
  });
}

/** How many Supporters there are, asked only where the count is shown */
export function useSupporterCountQuery(enabled: boolean) {
  return useQuery({
    queryKey: subscriptionKeys.supporters(),
    queryFn: () => SubscriptionAPI.getSupporterCount(),
    enabled,
    staleTime: 60 * 60 * 1000,
  });
}

export function useCreateCheckout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateCheckoutSessionDto) =>
      SubscriptionAPI.createCheckoutSession(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() });
    },
  });
}

/** Starts the Coach trial; the subscription then says it runs */
export function useStartCoachTrial() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => SubscriptionAPI.startCoachTrial(),
    onSuccess: (subscription) => {
      queryClient.setQueryData(subscriptionKeys.current(), subscription);
    },
  });
}

/** Records that the coach was told of a trial that started on its own */
export function useMarkCoachTrialSeen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => SubscriptionAPI.markCoachTrialSeen(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() });
    },
  });
}

/** Shows or hides the Supporter badge others see */
export function useUpdateSupporterBadge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (show: boolean) => SubscriptionAPI.updateSupporterBadge(show),
    onSuccess: (subscription) => {
      queryClient.setQueryData(subscriptionKeys.current(), subscription);
      queryClient.invalidateQueries({
        queryKey: [...subscriptionKeys.all, 'badges'],
      });
    },
  });
}

/**
 * Which of these people show the Supporter badge: one request per list
 * (a club, a dashboard, the conversations), only on instances that sell
 */
export function useSupporterBadges(userIds: readonly number[]) {
  const { data: subscription } = useCurrentSubscription();
  const ids = [...new Set(userIds)].sort((a, b) => a - b).slice(0, 200);
  const { data } = useQuery({
    queryKey: subscriptionKeys.badges(ids),
    queryFn: () => SubscriptionAPI.getSupporterBadges(ids),
    enabled: !!subscription?.billingEnabled && ids.length > 0,
    staleTime: 5 * 60 * 1000,
  });
  return new Set(data ?? []);
}

/** Shows or hides the user on the Supporter wall of the website */
export function useUpdateSupporterWall() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: UpdateSupporterWallDto) =>
      SubscriptionAPI.updateSupporterWall(data),
    onSuccess: (subscription) => {
      queryClient.setQueryData(subscriptionKeys.current(), subscription);
    },
  });
}

export function useCancelSubscription() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => SubscriptionAPI.cancelSubscription(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() });
    },
  });
}

export function useResumeSubscription() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => SubscriptionAPI.resumeSubscription(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() });
    },
  });
}

export function useInvoices() {
  return useQuery({
    queryKey: subscriptionKeys.invoices(),
    queryFn: () => SubscriptionAPI.getInvoices(),
  });
}

export function useCustomerPortal() {
  return useMutation({
    mutationFn: (returnUrl: string) =>
      SubscriptionAPI.getCustomerPortalUrl(returnUrl),
  });
}

/**
 * Buys the Supporter subscription in the app's store, then has the API
 * check and record the purchase: a StoreKit transaction signed by the App
 * Store, or a Google Play purchase token the API reads back from Google.
 * `productId` is the store's product (see storeProductId).
 */
export function useStorePurchase(store: StoreChannel) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      productId,
      ...origin
    }: {
      productId: string;
      /** What led to the purchase, for the funnels */
      feature?: Feature;
      source?: string;
    }) => {
      if (store === 'app-store') {
        const appAccountToken = await SubscriptionAPI.getAppleAccountToken();
        const signedTransaction = await buySupporter(
          productId,
          appAccountToken,
        );
        await SubscriptionAPI.recordAppleTransaction(signedTransaction, origin);
        return;
      }
      const accountToken = await SubscriptionAPI.getGoogleAccountToken();
      const purchaseToken = await buySupporterOnPlay(productId, accountToken);
      await SubscriptionAPI.recordGooglePurchase(purchaseToken, origin);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() });
    },
  });
}

/**
 * Restores the store's purchases (required by App Review, and what brings
 * a subscription back on a new phone): records the active Supporter
 * subscription of the Apple ID or Google account. Resolves to whether
 * there was one.
 */
export function useRestoreStorePurchases(store: StoreChannel) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      if (store === 'app-store') {
        const transactions = await activeSupporterTransactions();
        for (const signedTransaction of transactions) {
          await SubscriptionAPI.recordAppleTransaction(signedTransaction);
        }
        return transactions.length > 0;
      }
      let restored = false;
      for (const purchaseToken of await activeSupporterPurchaseTokens()) {
        restored =
          (await SubscriptionAPI.recordGooglePurchase(purchaseToken)) ||
          restored;
      }
      return restored;
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() });
    },
  });
}
