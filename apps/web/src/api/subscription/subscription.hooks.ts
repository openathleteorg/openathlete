import { activeSupporterTransactions, buySupporter } from '@/utils/app-store';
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
 * Buys the Supporter subscription in the iOS app: StoreKit charges the user,
 * then the API verifies Apple's signature and records it.
 */
export function useAppStorePurchase() {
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
      const appAccountToken = await SubscriptionAPI.getAppleAccountToken();
      const signedTransaction = await buySupporter(productId, appAccountToken);
      return SubscriptionAPI.recordAppleTransaction(signedTransaction, origin);
    },
    onSuccess: (subscription) => {
      queryClient.setQueryData(subscriptionKeys.current(), subscription);
    },
  });
}

/**
 * Restores App Store purchases (required by App Review): records the Apple
 * ID's active Supporter subscription, e.g. on a new device. Resolves to
 * whether there was one.
 */
export function useRestoreAppStorePurchases() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const transactions = await activeSupporterTransactions();
      for (const signedTransaction of transactions) {
        await SubscriptionAPI.recordAppleTransaction(signedTransaction);
      }
      return transactions.length > 0;
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() });
    },
  });
}
