import {
  useRefreshRoutingServiceMutation,
  useRemoveRoutingKeyMutation,
  useRoutingServiceQuery,
  useSaveRoutingKeyMutation,
} from '@/api/routing-service';
import { ConfirmAction } from '@/components/confirm-action';
import {
  EarlyAccessChip,
  LockedPanel,
} from '@/components/supporter-perks/locks';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { cn } from '@/utils/shadcn';
import { isAxiosError } from 'axios';
import {
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';

import {
  Feature,
  ROUTING_ERROR,
  type RoutingQuota,
  type RoutingServiceStatusDto,
  type RoutingUse,
  saveRoutingKeyDtoSchema,
} from '@openathlete/shared';

import {
  SettingsPanel,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from './settings-section';

const SIGNUP_URL = 'https://account.heigit.org/signup';
/** Asking costs requests: numbers younger than this are shown as they are */
const FRESH_MS = 10 * 60_000;

const number = (value: number) =>
  new Intl.NumberFormat(getLocale()).format(value);
const dateTime = (value: string) =>
  new Intl.DateTimeFormat(getLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));

function errorText(error: unknown) {
  const message = isAxiosError(error)
    ? error.response?.data?.message
    : undefined;
  if (message === ROUTING_ERROR.keyRejected) return m.route_key_rejected();
  if (message === ROUTING_ERROR.unavailable) return m.route_key_unavailable();
  return m.route_key_failed();
}

/** The user's own openrouteservice key: planning a route runs on it */
export function RoutePlanningSection() {
  const { data: status, isPending, refetch } = useRoutingServiceQuery();
  const { available, hidden } = useFeature(Feature.TRAINING_ROUTES);
  const saved = !!status && status.state !== 'disconnected';

  // Nothing this build may offer, unless there is a key to remove
  if (hidden && !saved) return null;

  return (
    <SettingsSection
      title={m.route_key_title()}
      description={m.route_key_description()}
      action={<EarlyAccessChip feature={Feature.TRAINING_ROUTES} />}
      data-route-planning
    >
      {isPending ? (
        <SettingsRowsSkeleton count={1} />
      ) : !status ? (
        <SettingsPanel>
          <SettingsRow description={m.route_key_load_failed()}>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {m.offline_retry()}
            </Button>
          </SettingsRow>
        </SettingsPanel>
      ) : !saved && !available ? (
        <LockedPanel feature={Feature.TRAINING_ROUTES} place="route-key" />
      ) : !saved ? (
        <SettingsPanel padded className="space-y-4 divide-y-0">
          <ol className="list-decimal space-y-2 pl-5 text-sm marker:text-muted-foreground">
            <li>
              <p>{m.route_key_step_account()}</p>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="my-1.5 max-md:h-11"
              >
                <a href={SIGNUP_URL} target="_blank" rel="noreferrer">
                  {m.route_key_open_signup()}
                  <ExternalLink aria-hidden className="size-3.5" />
                </a>
              </Button>
            </li>
            <li>{m.route_key_step_copy()}</li>
            <li>{m.route_key_step_paste()}</li>
          </ol>
          <KeyForm />
        </SettingsPanel>
      ) : (
        <SavedKey status={status} usable={available} />
      )}
    </SettingsSection>
  );
}

function KeyForm({ onSaved }: { onSaved?: () => void }) {
  const save = useSaveRoutingKeyMutation();
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = saveRoutingKeyDtoSchema.safeParse({ apiKey });
    if (!body.success) {
      setError(m.route_key_rejected());
      return;
    }
    setError(null);
    save.mutate(body.data, {
      onSuccess: () => {
        setApiKey('');
        toast.success(m.route_key_saved());
        onSaved?.();
      },
      onError: (failure) => setError(errorText(failure)),
    });
  };

  return (
    <form className="space-y-2" onSubmit={submit}>
      <Label htmlFor="route-key">{m.route_key_label()}</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="route-key"
          type="password"
          className="max-sm:h-11"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby="route-key-hint"
        />
        <Button
          type="submit"
          className="max-sm:h-11"
          disabled={!apiKey.trim()}
          isLoading={save.isPending}
        >
          {m.route_key_save()}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      <p id="route-key-hint" className="text-sm text-muted-foreground">
        {m.route_key_privacy()}
      </p>
    </form>
  );
}

function SavedKey({
  status,
  usable,
}: {
  status: RoutingServiceStatusDto;
  /** False leaves only removing it: planning is locked for this user */
  usable: boolean;
}) {
  const remove = useRemoveRoutingKeyMutation();
  const refresh = useRefreshRoutingServiceMutation();
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [open, setOpen] = useState(false);
  const rejected = status.state === 'key_rejected';

  const update = () =>
    refresh.mutate(undefined, {
      onError: (error) => toast.error(errorText(error)),
    });
  const toggle = (next: boolean) => {
    setOpen(next);
    const age = Date.now() - new Date(status.checkedAt ?? 0).getTime();
    if (next && age > FRESH_MS && !refresh.isPending) update();
  };

  return (
    <SettingsPanel>
      <SettingsRow
        stacked
        title={
          rejected ? (
            <span
              role="alert"
              className="flex items-start gap-1.5 text-destructive-foreground"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              {m.route_key_no_longer_accepted()}
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-green-600 dark:text-green-400">
              <CheckCircle2 className="size-4 shrink-0" />
              {m.route_key_connected()}
            </span>
          )
        }
        description={m.route_key_hint({ hint: status.keyHint ?? '' })}
      >
        {usable && !rejected && (
          <Button
            variant="outline"
            size="sm"
            className="max-md:h-11"
            onClick={() => setReplacing(!replacing)}
            aria-expanded={replacing}
          >
            {m.route_key_replace()}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="text-destructive-foreground max-md:h-11"
          onClick={() => setRemoving(true)}
        >
          {m.remove()}
        </Button>
      </SettingsRow>
      {usable && (rejected || replacing) && (
        <div className="p-4">
          <KeyForm onSaved={() => setReplacing(false)} />
        </div>
      )}
      {usable && !rejected && (
        <Collapsible open={open} onOpenChange={toggle}>
          <CollapsibleTrigger className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            {m.route_key_quota_title()}
            <ChevronDown
              className={cn(
                'size-4 shrink-0 transition-transform',
                open && 'rotate-180',
              )}
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-5 border-t bg-muted/30 p-4">
            <p className="text-sm text-muted-foreground">
              {m.route_key_quota_intro()}
            </p>
            <ul className="space-y-5" aria-busy={refresh.isPending}>
              {status.quotas.map((quota) => (
                <Quota key={quota.use} quota={quota} />
              ))}
            </ul>
            <p className="text-sm text-muted-foreground">
              {m.route_key_quota_minute()}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">
                {status.checkedAt &&
                  m.route_key_checked({
                    date: dateTime(status.checkedAt),
                  })}{' '}
                {m.route_key_refresh_cost()}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="max-md:h-11"
                onClick={update}
                isLoading={refresh.isPending}
                aria-label={m.route_key_refresh()}
              >
                <RefreshCw className="size-4" />
                {m.route_key_refresh()}
              </Button>
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
      <ConfirmAction
        open={removing}
        onClose={() => setRemoving(false)}
        onConfirm={() =>
          remove.mutate(undefined, {
            onError: () => toast.error(m.route_key_failed()),
            onSettled: () => setRemoving(false),
          })
        }
        title={m.route_key_remove_title()}
        message={m.route_key_remove_message()}
        confirmText={m.remove()}
        isLoading={remove.isPending}
      />
    </SettingsPanel>
  );
}

const USE_TEXTS: Record<
  RoutingUse,
  { title: () => string; hint: () => string }
> = {
  directions: {
    title: m.route_key_directions,
    hint: m.route_key_directions_hint,
  },
  geocoding: {
    title: m.route_key_geocoding,
    hint: m.route_key_geocoding_hint,
  },
  snapping: { title: m.route_key_snapping, hint: m.route_key_snapping_hint },
};

/** What is left of one use, in words first: the bar only repeats them */
function Quota({ quota }: { quota: RoutingQuota }) {
  const { use, limit, remaining, resetsAt } = quota;
  const { title, hint } = USE_TEXTS[use];
  const left =
    remaining === null
      ? m.route_key_left_unknown()
      : remaining === 0
        ? m.route_key_used_up()
        : limit === null
          ? m.route_key_left_only({ remaining: number(remaining) })
          : m.route_key_left({
              remaining: number(remaining),
              limit: number(limit),
            });
  const share =
    remaining !== null && limit ? Math.min(1, remaining / limit) : null;

  return (
    <li className="space-y-1.5" data-routing-use={use}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-medium">{title()}</span>
        <span className="tabular-nums">{left}</span>
      </div>
      {share !== null && (
        <div
          role="progressbar"
          aria-label={title()}
          aria-valuemin={0}
          aria-valuemax={limit ?? undefined}
          aria-valuenow={remaining ?? undefined}
          aria-valuetext={left}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn(
              'h-full rounded-full',
              share < 0.1 ? 'bg-destructive' : 'bg-primary',
            )}
            style={{ width: `${share * 100}%` }}
          />
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {hint()}
        {resetsAt &&
          remaining !== limit &&
          ` ${m.route_key_resets({ date: dateTime(resetsAt) })}`}
      </p>
    </li>
  );
}
