import {
  useDeleteMenstrualDataMutation,
  useMenstrualSettingsQuery,
  useMenstrualSharesQuery,
  useUnshareMenstrualCycleMutation,
  useUpdateMenstrualSettingsMutation,
} from '@/api/menstrual-cycle';
import { ConfirmAction } from '@/components/confirm-action';
import { Button } from '@/components/ui/button';
import { ChoiceChip } from '@/components/ui/choice-chip';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { m } from '@/paraglide/messages';
import { NO_CAPTURE, NO_CAPTURE_CLASS } from '@/utils/no-capture';
import {
  SettingsPanel,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from '@/views/dashboard/settings-view/settings-section';
import { useState } from 'react';
import { toast } from 'sonner';

import {
  MenstrualShareDto,
  UpdateMenstrualSettingsDto,
} from '@openathlete/shared';

import { MenstrualDayDialog } from './menstrual-day-dialog';

const saveFailed = () => toast.error(m.menstrual_save_failed());

/**
 * The athlete's opt-in to the cycle tracking, who sees it, and the way to
 * delete it all, which is offered while it is off too.
 */
export function MenstrualSettingsCard() {
  const { data: settings, isError, refetch } = useMenstrualSettingsQuery();
  const shares = useMenstrualSharesQuery();
  const update = useUpdateMenstrualSettingsMutation();
  const deleteAll = useDeleteMenstrualDataMutation();
  const [confirmingShares, setConfirmingShares] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [logging, setLogging] = useState<Date | null>(null);
  const [checking, setChecking] = useState(false);

  const save = (body: UpdateMenstrualSettingsDto) =>
    update.mutate(body, { onError: saveFailed });

  const toggle = async (enabled: boolean) => {
    if (!enabled) return save({ enabled });
    // The shares come back with the tracking. Asked for again, and nothing is
    // turned on without the answer: a coach must not get in unannounced
    setChecking(true);
    const { data: current, isError: unknown } = await shares.refetch();
    setChecking(false);
    if (unknown || !current) return saveFailed();
    if (current.length > 0) setConfirmingShares(true);
    else save({ enabled });
  };

  const coaches = shares.data ?? [];
  const contraception = settings?.hormonalContraception ?? null;

  return (
    <div className={NO_CAPTURE_CLASS} {...NO_CAPTURE} data-menstrual-settings>
      <SettingsSection
        title={m.menstrual_title()}
        description={m.menstrual_settings_description()}
      >
        {isError ? (
          <SettingsPanel>
            <SettingsRow description={m.menstrual_load_failed()}>
              <Button variant="outline" onClick={() => void refetch()}>
                {m.offline_retry()}
              </Button>
            </SettingsRow>
          </SettingsPanel>
        ) : !settings ? (
          <SettingsRowsSkeleton count={1} />
        ) : (
          <SettingsPanel>
            <SettingsRow
              title={
                <Label htmlFor="menstrual-enabled">
                  {m.menstrual_enable()}
                </Label>
              }
              description={m.menstrual_enable_description()}
            >
              {/* 44 px touch target: the switch itself is 24 px high */}
              <div className="flex min-h-11 min-w-11 items-center justify-end">
                <Switch
                  id="menstrual-enabled"
                  checked={settings.enabled}
                  disabled={update.isPending || checking}
                  onCheckedChange={(checked) => void toggle(checked)}
                />
              </div>
            </SettingsRow>

            {settings.enabled && (
              <>
                <SettingsRow
                  title={m.menstrual_log_today()}
                  description={m.menstrual_log_today_description()}
                >
                  <Button
                    variant="outline"
                    className="min-h-11"
                    onClick={() => setLogging(new Date())}
                  >
                    {m.menstrual_log()}
                  </Button>
                </SettingsRow>
                <SettingsRow
                  stacked
                  role="group"
                  aria-label={m.menstrual_contraception()}
                  title={m.menstrual_contraception()}
                  description={m.menstrual_contraception_description()}
                >
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        [true, m.questionnaire_yes()],
                        [false, m.questionnaire_no()],
                        [null, m.menstrual_contraception_unsaid()],
                      ] as const
                    ).map(([value, label]) => (
                      <ChoiceChip
                        key={label}
                        label={label}
                        selected={contraception === value}
                        onToggle={() =>
                          contraception !== value &&
                          save({ hormonalContraception: value })
                        }
                      />
                    ))}
                  </div>
                </SettingsRow>
              </>
            )}

            {coaches.length > 0 && (
              <div className="space-y-2 px-4 py-3">
                <p className="text-sm font-medium">
                  {m.menstrual_shares_title()}
                </p>
                <p className="text-sm text-muted-foreground">
                  {settings.enabled
                    ? m.menstrual_shares_description()
                    : m.menstrual_shares_description_off()}
                </p>
                <SharedCoaches coaches={coaches} />
              </div>
            )}

            {settings.hasData && (
              <SettingsRow
                stacked
                title={m.menstrual_delete()}
                description={m.menstrual_delete_description()}
              >
                <Button
                  variant="outline"
                  className="min-h-11 text-destructive-foreground"
                  onClick={() => setDeleting(true)}
                >
                  {m.menstrual_delete()}
                </Button>
              </SettingsRow>
            )}
          </SettingsPanel>
        )}
      </SettingsSection>

      <MenstrualDayDialog date={logging} onClose={() => setLogging(null)} />
      <ConfirmAction
        sensitive
        open={confirmingShares}
        onClose={() => setConfirmingShares(false)}
        onConfirm={() =>
          update.mutate(
            { enabled: true },
            {
              onSuccess: () => setConfirmingShares(false),
              onError: saveFailed,
            },
          )
        }
        title={m.menstrual_enable_shares_title()}
        message={m.menstrual_enable_shares_message()}
        confirmText={m.menstrual_enable_confirm()}
        isLoading={update.isPending}
      >
        <SharedCoaches coaches={coaches} />
      </ConfirmAction>
      <ConfirmAction
        sensitive
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() =>
          deleteAll.mutate(undefined, {
            onSuccess: () => setDeleting(false),
            onError: saveFailed,
          })
        }
        title={m.menstrual_delete()}
        message={m.menstrual_delete_confirm()}
        confirmText={m.delete_()}
        isLoading={deleteAll.isPending}
      />
    </div>
  );
}

function SharedCoaches({ coaches }: { coaches: MenstrualShareDto[] }) {
  const unshare = useUnshareMenstrualCycleMutation();
  return (
    <ul className="divide-y" data-menstrual-shares>
      {coaches.map((coach) => {
        const name = `${coach.firstName} ${coach.lastName}`;
        return (
          <li
            key={coach.coachUserId}
            className="flex min-h-11 items-center justify-between gap-3 py-1"
          >
            <span className="min-w-0 text-sm break-words">{name}</span>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              aria-label={m.menstrual_unshare_label({ name })}
              disabled={unshare.isPending}
              // Enter here removes the coach: it must not also confirm the
              // dialog around the list
              onKeyDown={(event) => event.stopPropagation()}
              onClick={() =>
                unshare.mutate(coach.coachUserId, { onError: saveFailed })
              }
            >
              {m.menstrual_unshare()}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
