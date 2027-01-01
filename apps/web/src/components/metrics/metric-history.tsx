import { AthleteMetric, useDeleteMetricMutation } from '@/api/metric';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { getMetricUnit } from '@/utils/metric-unit';
import { addMonths, format } from 'date-fns';
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  formatMetricValue,
  hasOwnUnit,
  metricDayToDate,
  toMetricDay,
} from './metric-stats';
import { useMetricDateLabel } from './metric-utils';

const HISTORY_PREVIEW = 5;

interface EntryProps {
  metric: AthleteMetric;
  hidden: boolean;
  onEdit: (button: HTMLButtonElement) => void;
  selected: boolean;
  athleteId?: number;
}

function HistoryEntry({
  metric,
  hidden,
  onEdit,
  athleteId,
  selected,
}: EntryProps) {
  const units = useUnits();
  const dateLabel = useMetricDateLabel();
  const [confirming, setConfirming] = useState(false);
  const deleteMetric = useDeleteMetricMutation();
  const label = dateLabel(toMetricDay(metric.date));

  const handleDelete = async () => {
    try {
      await deleteMetric.mutateAsync({ id: metric.athleteMetricId, athleteId });
      toast.success(m.metrics_value_deleted());
    } catch {
      toast.error(m.metrics_save_failed());
      setConfirming(false);
    }
  };

  return (
    <li
      data-metric-day={toMetricDay(metric.date)}
      aria-current={selected ? 'date' : undefined}
      className="flex min-h-11 flex-wrap items-center gap-2 border-t text-sm tabular-nums aria-[current=date]:bg-accent"
    >
      <span className="flex min-w-0 flex-1 flex-col py-1">
        <span className="text-muted-foreground">
          {label}
          {metric.source === 'GARMIN' && (
            <span data-garmin-attribution="metric"> · Garmin</span>
          )}
        </span>
        {metric.notes && (
          <span className="truncate text-xs text-muted-foreground">
            {metric.notes}
          </span>
        )}
      </span>
      {hidden && (
        <span className="text-xs text-muted-foreground">
          {m.metrics_hidden_badge()}
        </span>
      )}
      <span className="font-medium">
        {formatMetricValue(metric.type, metric.value, units.unitSystem)}
        {!hasOwnUnit(metric.type) && (
          <span className="ml-1 text-xs font-normal text-muted-foreground">
            {getMetricUnit(metric.type, units.unitSystem)}
          </span>
        )}
      </span>
      {confirming ? (
        <>
          <Button
            variant="destructive"
            size="sm"
            isLoading={deleteMetric.isPending}
            onClick={handleDelete}
          >
            {m.metrics_delete_confirm()}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirming(false)}
          >
            {m.cancel()}
          </Button>
        </>
      ) : (
        <>
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.metrics_edit_value_label({ date: label })}
            onClick={(event) => onEdit(event.currentTarget)}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.metrics_delete_value_label({ date: label })}
            onClick={() => setConfirming(true)}
          >
            <Trash2 className="size-4" />
          </Button>
        </>
      )}
    </li>
  );
}

interface Props {
  /** Newest first, including any values hidden from the chart. */
  entries: AthleteMetric[];
  hiddenDays: Set<string>;
  athleteId?: number;
  onEdit: (entry: AthleteMetric, button: HTMLButtonElement) => void;
}

export function MetricHistory({
  entries,
  hiddenDays,
  athleteId,
  onEdit,
}: Props) {
  const [month, setMonth] = useState<string>();
  const [day, setDay] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const newest = toMetricDay(entries[0].date);
  const oldest = toMetricDay(entries[entries.length - 1].date);
  const shown = month
    ? entries.filter((entry) => toMetricDay(entry.date).startsWith(month))
    : entries.slice(0, HISTORY_PREVIEW);
  const current = metricDayToDate(`${month ?? newest.slice(0, 7)}-01`);
  const missingDay =
    day && !shown.some((entry) => toMetricDay(entry.date) === day);

  // Only an explicit jump moves the list. Edits and refetches keep its position.
  useEffect(() => {
    const rows = list.current;
    if (!rows) return;
    rows.scrollTop = 0;
    if (day)
      rows
        .querySelector('[aria-current="date"]')
        ?.scrollIntoView({ block: 'nearest' });
  }, [day, month]);

  const move = (offset: number) => {
    setDay('');
    setMonth(format(addMonths(current, offset), 'yyyy-MM'));
  };

  return (
    <div className="min-w-0 flex-[3_1_18rem]" data-metric-history>
      <h3 className="mb-1.5 text-sm font-semibold">{m.metrics_history()}</h3>
      {month && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="flex flex-1 items-center justify-between gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.calendar_previous_month()}
              disabled={month <= oldest.slice(0, 7)}
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </Button>
            <span
              className="inline-block text-sm font-medium first-letter:uppercase"
              aria-live="polite"
            >
              {current.toLocaleDateString(getDateLocale(getLocale()), {
                month: 'long',
                year: 'numeric',
              })}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.calendar_next_month()}
              disabled={month >= newest.slice(0, 7)}
              onClick={() => move(1)}
            >
              <ChevronRight />
            </Button>
          </div>
          <Input
            type="date"
            className="w-full sm:w-auto"
            aria-label={m.calendar_go_to_date()}
            min={oldest}
            max={newest}
            value={day}
            onChange={(event) => {
              const date = event.target.value;
              setDay(date);
              // A year being typed goes through 0002, 0020…
              if (date >= oldest && date <= newest) setMonth(date.slice(0, 7));
            }}
          />
        </div>
      )}
      {(!shown.length || missingDay) && (
        <p role="status" className="py-2 text-sm text-muted-foreground">
          {m.no_data_for_period()}
        </p>
      )}
      <ul ref={list} className={month ? 'max-h-80 overflow-y-auto' : undefined}>
        {shown.map((metric) => (
          <HistoryEntry
            key={metric.athleteMetricId}
            metric={metric}
            hidden={hiddenDays.has(toMetricDay(metric.date))}
            selected={day === toMetricDay(metric.date)}
            onEdit={(button) => onEdit(metric, button)}
            athleteId={athleteId}
          />
        ))}
      </ul>
      {(month || entries.length > HISTORY_PREVIEW) && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1"
          aria-expanded={!!month}
          onClick={() => {
            setDay('');
            setMonth(month ? undefined : newest.slice(0, 7));
          }}
        >
          {month
            ? m.metrics_show_less_history()
            : m.metrics_browse_history({
                count: entries.length.toLocaleString(getLocale()),
              })}
        </Button>
      )}
    </div>
  );
}
