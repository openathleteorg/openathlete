import { useInviteAthletesMutation } from '@/api/athlete';
import { CoachJoinLinkCard } from '@/components/coach-join-link';
import { FreeAthleteSlots } from '@/components/coach/coach-trial';
import { FormProvider, RHFTextarea } from '@/components/hook-form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { m } from '@/paraglide/messages';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { cn } from '@/utils/shadcn';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, CircleAlert, CircleMinus } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import z from 'zod';

import {
  INVITE_ATHLETE_RESULT,
  InviteAthleteResult,
  InviteAthletesResponseDto,
  MAX_BULK_INVITATIONS,
  parseEmailList,
} from '@openathlete/shared';

const inviteAthletesFormSchema = z.object({ emails: z.string() });

type InviteAthletesForm = z.infer<typeof inviteAthletesFormSchema>;

const RESULT_LABEL: Record<InviteAthleteResult, () => string> = {
  INVITED: m.invite_athletes_result_invited,
  ALREADY_LINKED: m.invite_athletes_result_already_linked,
  ALREADY_INVITED: m.invite_athletes_result_already_invited,
  SELF: m.invite_athletes_result_self,
  ATHLETE_LIMIT_REACHED: m.invite_athletes_result_limit,
  INVALID: m.invite_athletes_result_invalid,
  ERROR: m.invite_athletes_result_error,
};

/** Nothing to do about these: the athlete has, or will get, the invitation */
const SETTLED: InviteAthleteResult[] = [
  INVITE_ATHLETE_RESULT.INVITED,
  INVITE_ATHLETE_RESULT.ALREADY_LINKED,
  INVITE_ATHLETE_RESULT.ALREADY_INVITED,
];

function ResultIcon({ result }: { result: InviteAthleteResult }) {
  if (result === INVITE_ATHLETE_RESULT.INVITED) {
    return <CheckCircle2 className="size-4 shrink-0 text-primary" />;
  }
  if (SETTLED.includes(result) || result === INVITE_ATHLETE_RESULT.SELF) {
    return <CircleMinus className="size-4 shrink-0 text-muted-foreground" />;
  }
  return <CircleAlert className="size-4 shrink-0 text-destructive" />;
}

interface P {
  open: boolean;
  onClose: () => void;
  /** One address: the single invitation, as before */
  onInvite: (email: string) => void;
  isLoading?: boolean;
  /** Opens the way to more athletes, when the limit stopped invitations */
  onLimitReached: () => void;
  /** Offers the join link above the addresses */
  withJoinLink?: boolean;
}

export function InviteAthleteDialog({
  open,
  onClose,
  onInvite,
  isLoading,
  onLimitReached,
  withJoinLink = false,
}: P) {
  const posthog = usePostHog();
  const [results, setResults] = useState<InviteAthletesResponseDto | null>(
    null,
  );
  const methods = useForm<InviteAthletesForm>({
    resolver: zodResolver(inviteAthletesFormSchema),
    defaultValues: { emails: '' },
  });
  const { handleSubmit, reset, watch } = methods;
  const text = watch('emails');
  const parsed = useMemo(() => parseEmailList(text ?? ''), [text]);
  const count = parsed.valid.length;
  const tooMany = count > MAX_BULK_INVITATIONS;

  const inviteMany = useInviteAthletesMutation({
    onSuccess: (response) => {
      setResults(response);
      posthog?.capture(AnalyticsEvent.athletes_invited_bulk, {
        count: response.invited,
        submitted: response.results.length,
      });
    },
    onError: () => toast.error(m.invite_athletes_failed()),
  });
  const sending = isLoading || inviteMany.isPending;

  const close = () => {
    reset();
    setResults(null);
    onClose();
  };

  const onSubmit = handleSubmit(() => {
    if (count === 0 || tooMany) return;
    if (count === 1) {
      onInvite(parsed.valid[0]);
      reset();
      return;
    }
    inviteMany.mutate({ emails: parsed.valid });
  });

  const startOver = (emails: string[]) => {
    reset({ emails: emails.join('\n') });
    setResults(null);
  };

  const failed =
    results?.results
      .filter((r) => r.result === INVITE_ATHLETE_RESULT.ERROR)
      .map((r) => r.email) ?? [];
  const limitReached = results?.results.some(
    (r) => r.result === INVITE_ATHLETE_RESULT.ATHLETE_LIMIT_REACHED,
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{m.invite_athlete()}</DialogTitle>
        </DialogHeader>
        {results ? (
          <div className="flex min-w-0 flex-col gap-4">
            <p className="text-sm font-medium">
              {m.invite_athletes_results_summary({
                invited: results.invited,
                total: results.results.length,
              })}
            </p>
            <ul
              className="max-h-[50vh] divide-y overflow-y-auto rounded-md border"
              data-testid="invite-athletes-results"
            >
              {results.results.map(({ email, result }) => (
                <li
                  key={email}
                  className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-sm"
                >
                  <ResultIcon result={result} />
                  <span className="min-w-0 flex-1 break-all">{email}</span>
                  <span
                    className={cn(
                      'text-xs',
                      SETTLED.includes(result)
                        ? 'text-muted-foreground'
                        : 'text-destructive',
                    )}
                  >
                    {RESULT_LABEL[result]()}
                  </span>
                </li>
              ))}
            </ul>
            {limitReached && (
              <div className="flex flex-col gap-2 rounded-md bg-muted p-3 text-sm sm:flex-row sm:items-center">
                <p className="flex-1">{m.invite_athletes_limit_note()}</p>
                <Button
                  type="button"
                  size="sm"
                  className="max-md:h-11"
                  onClick={onLimitReached}
                >
                  {m.invite_athletes_limit_cta()}
                </Button>
              </div>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {failed.length > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  className="max-md:h-11"
                  onClick={() => startOver(failed)}
                >
                  {m.invite_athletes_retry_failed()}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="max-md:h-11"
                  onClick={() => startOver([])}
                >
                  {m.invite_athletes_invite_more()}
                </Button>
              )}
              <Button type="button" className="max-md:h-11" onClick={close}>
                {m.done()}
              </Button>
            </div>
          </div>
        ) : (
          <FormProvider methods={methods} onSubmit={onSubmit}>
            <div className="flex min-w-0 flex-col gap-4">
              {withJoinLink && (
                <>
                  <CoachJoinLinkCard source="dialog" />
                  <div
                    className="flex items-center gap-3 text-xs text-muted-foreground uppercase"
                    aria-hidden="true"
                  >
                    <span className="h-px flex-1 bg-border" />
                    {m.invite_athletes_or_email()}
                    <span className="h-px flex-1 bg-border" />
                  </div>
                </>
              )}
              <p className="text-sm text-muted-foreground">
                {m.invite_athletes_emails_hint()}
              </p>
              <RHFTextarea
                name="emails"
                label={m.invite_athletes_emails_label()}
                placeholder={m.invite_athletes_emails_placeholder()}
                rows={5}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                className="max-h-[40vh] min-h-28 text-base md:text-sm"
              />
              <FreeAthleteSlots adding={count} onSeePlans={onLimitReached} />
              {text.trim() !== '' && (
                <div className="flex flex-col gap-1 text-sm" aria-live="polite">
                  <p className="font-medium">
                    {m.invite_athletes_valid_count({ count })}
                  </p>
                  {tooMany && (
                    <p className="text-destructive">
                      {m.invite_athletes_too_many({
                        max: MAX_BULK_INVITATIONS,
                      })}
                    </p>
                  )}
                  {parsed.duplicates.length > 0 && (
                    <p className="break-all text-muted-foreground">
                      {m.invite_athletes_duplicates({
                        emails: parsed.duplicates.join(', '),
                      })}
                    </p>
                  )}
                  {parsed.invalid.length > 0 && (
                    <p className="break-all text-destructive">
                      {m.invite_athletes_invalid({
                        emails: parsed.invalid.join(', '),
                      })}
                    </p>
                  )}
                </div>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="max-md:h-11"
                  onClick={close}
                  disabled={sending}
                >
                  {m.cancel()}
                </Button>
                <Button
                  type="submit"
                  className="max-md:h-11"
                  isLoading={sending}
                  disabled={count === 0 || tooMany}
                >
                  {sending
                    ? m.sending()
                    : count > 1
                      ? m.invite_athletes_submit({ count })
                      : m.invite()}
                </Button>
              </div>
            </div>
          </FormProvider>
        )}
      </DialogContent>
    </Dialog>
  );
}
