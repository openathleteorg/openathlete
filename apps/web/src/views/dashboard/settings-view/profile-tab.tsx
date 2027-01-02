import { useGetMyAthleteQuery } from '@/api/athlete';
import { useCurrentSubscription } from '@/api/subscription';
import {
  useDeleteAccountMutation,
  useGetMeQuery,
  useUpdateAccountMutation,
} from '@/api/user';
import { userKeys } from '@/api/user/user.keys';
import { ConfirmAction } from '@/components/confirm-action';
import { FormProvider, RHFTextField } from '@/components/hook-form';
import { RHFSelect } from '@/components/hook-form/rhf-select';
import { MenstrualSettingsCard } from '@/components/menstrual-cycle';
import { SessionValidationSettingsCard } from '@/components/session-validation-settings-card';
import { AccentThemeSettings } from '@/components/supporter-perks/accent-theme';
import { Button } from '@/components/ui/button';
import { SelectItem } from '@/components/ui/select';
import { WeatherSettingsCard } from '@/components/weather-settings-card';
import { useAuthContext } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { getApiBaseUrl, isCapacitor } from '@/utils/capacitor';
import { revokeAppleSignIn } from '@/utils/firebase-auth';
import { openServerSelection } from '@/utils/mobile-server';
import { localizedPersonNameSchema } from '@/utils/person-name';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  BillingProvider,
  SubscriptionPlan,
  SubscriptionStatus,
  updateAccountDtoSchema,
} from '@openathlete/shared';

import { EmailPreferencesSection } from './email-preferences-section';
import { PrivacySection } from './privacy-section';
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from './settings-section';
import { TrainingProfileSection } from './training-profile-section';
import { TrainingRemindersSection } from './training-reminders-section';

export function ProfileTab() {
  const { user, logout } = useAuthContext();
  const queryClient = useQueryClient();
  const { data: me } = useGetMeQuery();
  const { data: athlete, isPending: isAthletePending } = useGetMyAthleteQuery();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const updateAccountMutation = useUpdateAccountMutation({
    onSuccess: async () => {
      toast.success(m.account_updated_successfully());
      // useUnits reads this query: without it, the old units stay on screen
      await queryClient.invalidateQueries({ queryKey: [userKeys.getMe] });
    },
  });
  const { data: subscription } = useCurrentSubscription();
  // Deleting the account cannot stop a store from billing
  const storeRenews =
    subscription?.status === SubscriptionStatus.ACTIVE &&
    !subscription.cancelAtPeriodEnd
      ? subscription.provider
      : null;
  const storeRenewalWarning =
    storeRenews === BillingProvider.APPLE
      ? m.delete_account_app_store_warning()
      : storeRenews === BillingProvider.GOOGLE
        ? m.delete_account_play_store_warning()
        : // A Coach plan may have replaced a store's subscription
          subscription?.provider === BillingProvider.STRIPE &&
            (subscription.plan === SubscriptionPlan.COACH ||
              subscription.plan === SubscriptionPlan.COACH_PRO)
          ? m.delete_account_other_store_warning()
          : null;
  const deleteAccountMutation = useDeleteAccountMutation({
    onSuccess: async () => {
      toast.success(m.account_deleted_successfully());
      await revokeAppleSignIn().catch((error: unknown) =>
        console.error('Revoking Sign in with Apple failed:', error),
      );
      logout();
    },
    onError: () => {
      toast.error(m.failed_to_delete_account());
    },
  });
  const methods = useForm<z.infer<typeof updateAccountDtoSchema>>({
    resolver: zodResolver(
      updateAccountDtoSchema.extend({
        firstName: localizedPersonNameSchema().optional(),
        lastName: localizedPersonNameSchema().optional(),
      }),
    ),
    defaultValues: {
      firstName: user?.firstName || '',
      lastName: user?.lastName || '',
      gender: user?.gender || undefined,
      unitSystem: user?.unitSystem || 'METRIC',
    },
  });

  const { handleSubmit, setValue } = methods;

  // The session's user is not refreshed after a change: saving this form with
  // its value would undo a choice made since sign-in
  useEffect(() => {
    if (me?.unitSystem) setValue('unitSystem', me.unitSystem);
  }, [me?.unitSystem, setValue]);

  // Sent only when changed: saving a name is not choosing units
  const onSubmit = handleSubmit(async ({ unitSystem, ...data }) =>
    updateAccountMutation.mutate(
      unitSystem !== (me?.unitSystem ?? user?.unitSystem)
        ? { ...data, unitSystem }
        : data,
    ),
  );
  return (
    <div className="space-y-8">
      <FormProvider methods={methods} onSubmit={onSubmit}>
        <SettingsPanel padded className="divide-y-0">
          <div className="grid gap-4 sm:grid-cols-2">
            <RHFTextField
              name="firstName"
              type="text"
              placeholder={m.first_name_placeholder()}
              label={m.first_name()}
              required
            />
            <RHFTextField
              name="lastName"
              type="text"
              placeholder={m.last_name_placeholder()}
              label={m.last_name()}
              required
            />
            <RHFSelect
              name="gender"
              label={m.gender()}
              placeholder={m.gender_placeholder()}
            >
              <SelectItem value="MALE">{m.gender_male()}</SelectItem>
              <SelectItem value="FEMALE">{m.gender_female()}</SelectItem>
              <SelectItem value="OTHER">{m.gender_other()}</SelectItem>
            </RHFSelect>

            <RHFSelect
              name="unitSystem"
              label={m.unit_system()}
              placeholder={m.unit_system_placeholder()}
            >
              <SelectItem value="METRIC">{m.unit_system_metric()}</SelectItem>
              <SelectItem value="IMPERIAL">
                {m.unit_system_imperial()}
              </SelectItem>
            </RHFSelect>
          </div>
          <div className="mt-4 flex justify-end">
            <Button
              type="submit"
              className="w-full sm:w-fit"
              isLoading={updateAccountMutation.isPending}
            >
              {m.update()}
            </Button>
          </div>
        </SettingsPanel>
      </FormProvider>
      {(isAthletePending || athlete?.athleteId) && (
        <SessionValidationSettingsCard athleteId={athlete?.athleteId} />
      )}
      {athlete?.athleteId && (
        <WeatherSettingsCard athleteId={athlete.athleteId} />
      )}
      {athlete?.athleteId && <MenstrualSettingsCard />}
      <AccentThemeSettings />
      <TrainingProfileSection />
      {athlete?.athleteId && <TrainingRemindersSection />}
      <EmailPreferencesSection />
      <PrivacySection />
      {isCapacitor() && (
        <SettingsSection title={m.mobile_server_title()}>
          <SettingsPanel>
            <SettingsRow
              stacked
              title={<span className="break-all">{getApiBaseUrl()}</span>}
              description={m.mobile_server_switch_warning()}
            >
              <Button variant="outline" onClick={openServerSelection}>
                {m.mobile_server_change()}
              </Button>
            </SettingsRow>
          </SettingsPanel>
        </SettingsSection>
      )}
      <SettingsPanel>
        <SettingsRow
          stacked
          title={m.delete_account()}
          description={m.delete_account_description()}
        >
          <Button
            variant="outline"
            className="text-destructive-foreground"
            onClick={() => setDeleteDialogOpen(true)}
          >
            {m.delete_account()}
          </Button>
        </SettingsRow>
      </SettingsPanel>
      <ConfirmAction
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={() => {
          deleteAccountMutation.mutate();
        }}
        title={m.delete_account()}
        message={
          storeRenewalWarning
            ? `${m.confirm_delete_account()} ${storeRenewalWarning}`
            : m.confirm_delete_account()
        }
        confirmText={m.delete_account()}
        isLoading={deleteAccountMutation.isPending}
      />
    </div>
  );
}
