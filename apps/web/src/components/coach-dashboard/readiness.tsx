import { useAcknowledgeReadinessMutation } from '@/api/coach';
import { MessagesAPI } from '@/api/messages/messages.api';
import { messagesKeys } from '@/api/messages/messages.keys';
import { useGetMeQuery } from '@/api/user';
import { useFeaturePaywall } from '@/components/supporter-perks/feature-paywall';
import { ButtonLock } from '@/components/supporter-perks/locks';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { StatusBadge, StatusTone } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';
import { useFeature } from '@/hooks/use-feature';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { connectorProviderLabelMap } from '@/utils/label-map/core/connector-provider.label-map';
import { getDateFnsLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import {
  CoachDashboardAthleteRowDto,
  ConnectorProvider,
  Feature,
  MessageThread,
  ReadinessDto,
  ReadinessSignalDto,
} from '@openathlete/shared';

import { MONITORING_METHOD_URL } from './auto-alerts-panel';
import {
  ReadinessLevel,
  activeSignals,
  firstName,
  readinessLevelLabel,
  signalDetail,
  signalTitle,
} from './coach-dashboard-format';

type Row = CoachDashboardAthleteRowDto;

const readinessTone = (level: ReadinessLevel): StatusTone => level;

const signalTone = (level: ReadinessSignalDto['level']): StatusTone =>
  level === 'usual' ? 'ok' : level;

const shortDay = (day: string) =>
  format(parseISO(day), 'd MMM', { locale: getDateFnsLocale(getLocale()) });

/**
 * The last 14 days of a metric against the athlete's norm, a band. Drawn
 * by hand: fourteen points need no chart library.
 */
function Sparkline({ signal }: { signal: ReadinessSignalDto }) {
  const points = signal.recent;
  if (points.length < 2) return null;
  const values = points.map((point) => point.value);
  const bounds = [
    ...values,
    ...(signal.low !== null ? [signal.low] : []),
    ...(signal.high !== null ? [signal.high] : []),
  ];
  const min = Math.min(...bounds);
  const max = Math.max(...bounds);
  const span = max - min || 1;
  const width = 112;
  const height = 32;
  const y = (value: number) =>
    height - 2 - ((value - min) / span) * (height - 4);
  const first = parseISO(points[0].day).getTime();
  const last = parseISO(points[points.length - 1].day).getTime();
  const x = (day: string) =>
    last === first
      ? width / 2
      : ((parseISO(day).getTime() - first) / (last - first)) * (width - 4) + 2;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0"
      aria-hidden
      data-readiness-sparkline
    >
      {signal.low !== null && signal.high !== null && (
        <rect
          x={0}
          width={width}
          y={y(signal.high)}
          height={Math.max(1, y(signal.low) - y(signal.high))}
          className="fill-muted"
        />
      )}
      <polyline
        fill="none"
        strokeWidth={1.5}
        className={cn(
          'stroke-current',
          signal.level === 'alert'
            ? 'text-status-alert'
            : signal.level === 'watch'
              ? 'text-status-watch'
              : 'text-muted-foreground',
        )}
        points={points
          .map((point) => `${x(point.day)},${y(point.value)}`)
          .join(' ')}
      />
    </svg>
  );
}

function SignalItem({ signal }: { signal: ReadinessSignalDto }) {
  const units = useUnits();
  const detail = signalDetail(signal, units.unitSystem);
  return (
    <li
      className={cn(
        'flex items-center justify-between gap-3 py-2',
        signal.acknowledged && 'opacity-60',
      )}
      data-readiness-signal={signal.kind}
    >
      <div className="min-w-0 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{signalTitle(signal)}</span>
          {signal.level !== 'usual' && (
            <StatusBadge
              tone={signalTone(signal.level)}
              muted={signal.acknowledged}
            >
              {readinessLevelLabel(signal.level)}
            </StatusBadge>
          )}
        </div>
        {detail && (
          <div className="text-muted-foreground tabular-nums">{detail}</div>
        )}
        {signal.since && signal.level !== 'usual' && (
          <div className="text-muted-foreground text-xs">
            {m.readiness_since({ date: shortDay(signal.since) })}
          </div>
        )}
      </div>
      <Sparkline signal={signal} />
    </li>
  );
}

/**
 * Sends a message in the one-to-one conversation with the athlete, opening
 * it when there is none.
 */
function useSendToAthlete(athleteUserId: number | null | undefined) {
  const queryClient = useQueryClient();
  const { data: me } = useGetMeQuery();
  return useMutation({
    mutationFn: async (content: string) => {
      if (!me || !athleteUserId) throw new Error('No conversation');
      const threads = await queryClient.fetchQuery({
        queryKey: messagesKeys.getUserThreads,
        queryFn: MessagesAPI.getUserThreads,
      });
      const pair = new Set([me.userId, athleteUserId]);
      const existing = threads.find(
        (thread: MessageThread) =>
          thread.participants?.length === 2 &&
          thread.participants.every((participant) =>
            pair.has(participant.userId),
          ),
      );
      const thread =
        existing ??
        (await MessagesAPI.createThread({
          participantUserIds: [me.userId, athleteUserId],
        }));
      await MessagesAPI.createMessage({
        messageThreadId: thread.messageThreadId,
        content,
      });
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: messagesKeys.getUserThreads }),
  });
}

function WriteToAthlete({
  row,
  draft,
  onDone,
}: {
  row: Row;
  draft: string;
  onDone: () => void;
}) {
  const [text, setText] = useState(draft);
  const send = useSendToAthlete(row.userId);
  return (
    <div className="space-y-2" data-readiness-write>
      <Textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={4}
        aria-label={m.readiness_write({ name: firstName(row) })}
        autoFocus
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone}>
          {m.cancel()}
        </Button>
        <Button
          size="sm"
          disabled={!text.trim() || send.isPending}
          isLoading={send.isPending}
          onClick={() =>
            send.mutate(text.trim(), {
              onSuccess: () => {
                toast.success(m.readiness_sent());
                onDone();
              },
              onError: () => toast.error(m.readiness_send_failed()),
            })
          }
        >
          {m.readiness_send()}
        </Button>
      </div>
    </div>
  );
}

/** The state of one athlete, in words, with what the coach can do next */
export function ReadinessDetails({
  row,
  readiness,
}: {
  row: Row;
  readiness: ReadinessDto;
}) {
  const acknowledge = useAcknowledgeReadinessMutation();
  const monitoringTool = useFeature(Feature.COACH_MONITORING_VIEW);
  const paywall = useFeaturePaywall();
  const [draft, setDraft] = useState<string | null>(null);
  const name = firstName(row);
  const notable = readiness.signals.filter(
    (signal) => signal.level !== 'usual',
  );
  const usual = readiness.signals.filter((signal) => signal.level === 'usual');
  // Only metrics that can alert: the API leaves out the others
  const { building } = readiness;
  const canWrite = !!row.userId && !row.demo;
  const source = readiness.latestSource
    ? connectorProviderLabelMap[readiness.latestSource as ConnectorProvider]
    : null;

  return (
    <div className="flex flex-col gap-3 text-sm" data-readiness-details>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{name}</span>
        <StatusBadge tone={readinessTone(readiness.level)}>
          {readinessLevelLabel(readiness.level)}
        </StatusBadge>
      </div>
      <p className="text-muted-foreground text-xs">
        {readiness.latestDay
          ? `${m.readiness_latest({ date: shortDay(readiness.latestDay) })}${source ? ` · ${source}` : ''}`
          : m.readiness_latest_none()}
      </p>

      {notable.length > 0 && (
        <ul className="divide-y" data-readiness-notable>
          {notable.map((signal, index) => (
            <SignalItem key={`${signal.kind}-${index}`} signal={signal} />
          ))}
        </ul>
      )}

      {usual.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="text-muted-foreground flex min-h-11 w-full items-center justify-between text-left md:min-h-8">
            {m.readiness_usual_title({ count: usual.length })}
            <ChevronDown className="size-4" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="divide-y">
              {usual.map((signal, index) => (
                <SignalItem key={`${signal.kind}-${index}`} signal={signal} />
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}

      {building.length > 0 && (
        <ul className="text-muted-foreground space-y-1 text-xs">
          {building.map((entry, index) => (
            <li key={`${entry.kind}-${index}`}>
              {m.readiness_building({
                metric: signalTitle({
                  ...entry,
                  level: 'usual',
                  since: null,
                  current: null,
                  low: null,
                  high: null,
                  unit: '',
                  acknowledged: false,
                  recent: [],
                }),
                have: entry.have,
                need: entry.need,
              })}
            </li>
          ))}
        </ul>
      )}

      {(!readiness.hasDevice || !readiness.hasHooper) && (
        <div
          className="bg-muted/50 space-y-2 rounded-lg p-3 text-xs"
          data-readiness-missing
        >
          {!readiness.hasDevice && <p>{m.readiness_no_device({ name })}</p>}
          {!readiness.hasHooper && <p>{m.readiness_no_hooper()}</p>}
          <div className="flex flex-wrap gap-2">
            {!readiness.hasDevice && canWrite && (
              <Button
                size="sm"
                variant="outline"
                className="max-md:min-h-11"
                onClick={() => setDraft(m.readiness_draft_device({ name }))}
              >
                {m.readiness_ask_device()}
              </Button>
            )}
            {!readiness.hasHooper && (
              <Button
                size="sm"
                variant="outline"
                className="max-md:min-h-11"
                asChild
              >
                <Link to={getPath(['dashboard', 'questionnaires', 'create'])}>
                  {m.readiness_plan_hooper()}
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}

      {draft !== null ? (
        <WriteToAthlete
          key={draft}
          row={row}
          draft={draft}
          onDone={() => setDraft(null)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {canWrite && (
            <Button
              size="sm"
              className="max-md:min-h-11"
              onClick={() => setDraft(m.readiness_draft({ name }))}
            >
              {m.readiness_write({ name })}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="max-md:min-h-11"
            asChild
          >
            <Link to={`${getPath(['dashboard', 'calendar'])}/${row.athleteId}`}>
              {m.readiness_tomorrow()}
            </Link>
          </Button>
          {monitoringTool.locked && !row.demo ? (
            <Button
              size="sm"
              variant="outline"
              className="max-md:min-h-11"
              onClick={() =>
                paywall.open(Feature.COACH_MONITORING_VIEW, 'readiness')
              }
              data-readiness-monitoring
            >
              {m.monitoring_open()}
              <ButtonLock feature={Feature.COACH_MONITORING_VIEW} />
            </Button>
          ) : monitoringTool.hidden ? null : (
            <Button
              size="sm"
              variant="outline"
              className="max-md:min-h-11"
              asChild
              data-readiness-monitoring
            >
              <Link
                to={`${getPath(['dashboard', 'monitoring', 'root'])}/${row.athleteId}`}
              >
                {m.monitoring_open()}
              </Link>
            </Button>
          )}
          {activeSignals(readiness).length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="max-md:min-h-11"
              disabled={acknowledge.isPending}
              onClick={() =>
                acknowledge.mutate(row.athleteId, {
                  onSuccess: () => toast.success(m.readiness_marked_seen()),
                })
              }
              data-readiness-seen
            >
              {m.readiness_mark_seen()}
            </Button>
          )}
        </div>
      )}

      <p className="text-muted-foreground border-t pt-2 text-xs">
        {m.readiness_disclaimer()}{' '}
        <a
          href={MONITORING_METHOD_URL}
          target="_blank"
          rel="noreferrer"
          className="text-foreground inline-flex items-center gap-1 underline underline-offset-2"
        >
          {m.monitoring_method_link()}
          <ExternalLink className="size-3" aria-hidden />
        </a>
      </p>
    </div>
  );
}

/**
 * The dashboard cell: the state as a pill and the count of signals; opens
 * the details (a sheet on a phone).
 */
export function ReadinessCell({
  row,
  open,
  onOpenChange,
}: {
  row: Row;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const paywall = useFeaturePaywall();
  const readiness = row.readiness;
  if ('locked' in readiness) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground px-1"
        onClick={() =>
          paywall.open(Feature.COACH_READINESS, 'coach_readiness_cell')
        }
        data-readiness-locked
      >
        –
        <ButtonLock feature={Feature.COACH_READINESS} />
      </Button>
    );
  }
  const count = activeSignals(readiness).length;
  const label = `${readinessLevelLabel(readiness.level)}${count ? ` · ${m.readiness_signals({ count })}` : ''}`;
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="focus-visible:ring-ring -mx-1 inline-flex min-h-11 items-center rounded-full px-1 focus-visible:ring-2 focus-visible:outline-none md:min-h-8"
          aria-label={`${m.readiness_open({ name: firstName(row) })}, ${label}`}
          data-readiness-cell={readiness.level}
        >
          <StatusBadge tone={readinessTone(readiness.level)}>
            {readinessLevelLabel(readiness.level)}
            {count > 0 && <span className="tabular-nums">· {count}</span>}
          </StatusBadge>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 max-w-[calc(100vw-2rem)]">
        <ReadinessDetails row={row} readiness={readiness} />
      </PopoverContent>
    </Popover>
  );
}
