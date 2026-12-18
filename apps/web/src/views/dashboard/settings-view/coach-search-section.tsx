import {
  useCoachSearchQuery,
  useSubmitCoachSearchMutation,
} from '@/api/coach-search';
import { useInstanceInfoQuery } from '@/api/instance';
import { COACH_SEARCH_PARAM } from '@/components/coach-search/coach-search-link';
import {
  FormProvider,
  RHFSelect,
  RHFTextField,
  RHFTextarea,
} from '@/components/hook-form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SelectItem } from '@/components/ui/select';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { sportTypeLabelMap } from '@/utils/label-map/core/sport-type.label-map';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import {
  COACH_SEARCH_BUDGETS,
  COACH_SEARCH_CITY_MAX,
  COACH_SEARCH_FORMATS,
  COACH_SEARCH_GOAL_MAX,
  COACH_SEARCH_LANGUAGES,
  CoachSearchRequest,
  CoachSearchRequestDto,
  ONBOARDING_SPORTS,
  coachSearchRequestDtoSchema,
} from '@openathlete/shared';

import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from './settings-section';

const FORMAT_LABELS: Record<
  (typeof COACH_SEARCH_FORMATS)[number],
  () => string
> = {
  REMOTE: m.coach_search_format_remote,
  IN_PERSON: m.coach_search_format_in_person,
  EITHER: m.coach_search_format_either,
};

const BUDGET_LABELS: Record<
  (typeof COACH_SEARCH_BUDGETS)[number],
  () => string
> = {
  UNDER_50: m.coach_search_budget_under_50,
  FROM_50_TO_100: m.coach_search_budget_50_100,
  FROM_100_TO_200: m.coach_search_budget_100_200,
  OVER_200: m.coach_search_budget_over_200,
  UNKNOWN: m.coach_search_budget_unknown,
};

/**
 * "I'm looking for a coach", for an athlete without one, on the hosted
 * instance only: it measures the demand for a coach directory.
 */
export function CoachSearchSection() {
  const { data: instance } = useInstanceInfoQuery();
  const enabled = !!instance?.coachSearch;
  const { data: sent, isSuccess: sentKnown } = useCoachSearchQuery({
    enabled,
  });
  const [open, setOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  // Opened from a "Looking for a coach?" link elsewhere in the app
  const linked = searchParams.get(COACH_SEARCH_PARAM) === 'open';
  if (!enabled) return null;

  const close = () => {
    setOpen(false);
    if (linked) {
      setSearchParams(
        (params) => {
          params.delete(COACH_SEARCH_PARAM);
          return params;
        },
        { replace: true },
      );
    }
  };

  return (
    <SettingsSection
      title={m.coach_search_title()}
      description={m.coach_search_description()}
    >
      <SettingsPanel data-coach-search>
        <SettingsRow
          title={sent ? m.coach_search_sent_title() : m.coach_search_open()}
          description={
            sent
              ? m.coach_search_sent({
                  date: new Date(sent.updatedAt).toLocaleDateString(
                    getLocale(),
                  ),
                })
              : m.coach_search_open_description()
          }
          stacked
        >
          <Button
            size="sm"
            variant={sent ? 'outline' : 'default'}
            onClick={() => setOpen(true)}
          >
            {sent ? m.coach_search_update() : m.coach_search_open()}
          </Button>
        </SettingsRow>
      </SettingsPanel>
      {/* The form starts from the request already sent, once known */}
      {(open || (linked && sentKnown)) && (
        <CoachSearchDialog sent={sent ?? null} onClose={close} />
      )}
    </SettingsSection>
  );
}

function CoachSearchDialog({
  sent,
  onClose,
}: {
  sent: CoachSearchRequest | null;
  onClose: () => void;
}) {
  const submit = useSubmitCoachSearchMutation();
  const appLanguage = getLocale().slice(0, 2);
  const methods = useForm<CoachSearchRequestDto>({
    resolver: zodResolver(coachSearchRequestDtoSchema),
    defaultValues: sent ?? {
      goal: '',
      city: '',
      language: COACH_SEARCH_LANGUAGES.find((code) => code === appLanguage),
    },
  });
  const languageNames = new Intl.DisplayNames([getLocale()], {
    type: 'language',
  });

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{m.coach_search_open()}</DialogTitle>
          <DialogDescription>{m.coach_search_consent()}</DialogDescription>
        </DialogHeader>
        <FormProvider
          methods={methods}
          onSubmit={methods.handleSubmit((dto) =>
            submit.mutate(dto, {
              onSuccess: () => {
                toast.success(m.coach_search_success());
                onClose();
              },
              onError: () => toast.error(m.coach_search_error()),
            }),
          )}
        >
          <div className="flex flex-col gap-4">
            <RHFSelect name="sport" label={m.sport()} required>
              {ONBOARDING_SPORTS.map((sport) => (
                <SelectItem key={sport} value={sport}>
                  {sportTypeLabelMap[sport]}
                </SelectItem>
              ))}
            </RHFSelect>
            <RHFTextarea
              name="goal"
              label={m.coach_search_goal()}
              placeholder={m.coach_search_goal_placeholder()}
              maxLength={COACH_SEARCH_GOAL_MAX}
              required
            />
            <RHFSelect
              name="language"
              label={m.coach_search_language()}
              required
            >
              {COACH_SEARCH_LANGUAGES.map((code) => (
                <SelectItem key={code} value={code}>
                  {languageNames.of(code)}
                </SelectItem>
              ))}
            </RHFSelect>
            <RHFSelect name="format" label={m.coach_search_format()} required>
              {COACH_SEARCH_FORMATS.map((format) => (
                <SelectItem key={format} value={format}>
                  {FORMAT_LABELS[format]()}
                </SelectItem>
              ))}
            </RHFSelect>
            <RHFTextField
              name="city"
              label={m.coach_search_city()}
              maxLength={COACH_SEARCH_CITY_MAX}
              autoComplete="address-level2"
            />
            <RHFSelect name="budget" label={m.coach_search_budget()} required>
              {COACH_SEARCH_BUDGETS.map((budget) => (
                <SelectItem key={budget} value={budget}>
                  {BUDGET_LABELS[budget]()}
                </SelectItem>
              ))}
            </RHFSelect>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={submit.isPending}
              >
                {m.cancel()}
              </Button>
              <Button type="submit" isLoading={submit.isPending}>
                {m.coach_search_submit()}
              </Button>
            </div>
          </div>
        </FormProvider>
      </DialogContent>
    </Dialog>
  );
}
