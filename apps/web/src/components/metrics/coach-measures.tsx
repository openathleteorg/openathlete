import {
  useDeleteOwnCustomValueMutation,
  useSaveOwnCustomValueMutation,
} from '@/api/custom-metric';
import { formatCustomValue } from '@/components/coach-dashboard/coach-dashboard-format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { format, parseISO } from 'date-fns';
import { X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { AthleteCustomMetricDto } from '@openathlete/shared';

/** Values shown under each measure: the latest ones */
const SHOWN_VALUES = 8;

/** "12,5" or "12.5": the decimal separator of the athlete's keyboard */
const parseDecimal = (text: string) => {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() === '' || !Number.isFinite(value) ? null : value;
};

const formatDate = (date: string) =>
  parseISO(date).toLocaleDateString(getLocale(), {
    day: 'numeric',
    month: 'short',
  });

function MeasureCard({ metric }: { metric: AthleteCustomMetricDto }) {
  const save = useSaveOwnCustomValueMutation();
  const remove = useDeleteOwnCustomValueMutation();
  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [text, setText] = useState('');
  const value = parseDecimal(text);
  const latest = metric.values.at(-1);
  const id = `custom-measure-${metric.customMetricId}`;

  const submit = () => {
    if (value === null) return;
    save.mutate(
      { customMetricId: metric.customMetricId, body: { date, value } },
      {
        onSuccess: () => setText(''),
        onError: () => toast.error(m.custom_metrics_error()),
      },
    );
  };

  return (
    <li
      className="space-y-3 rounded-xl border p-3"
      data-athlete-custom-metric={metric.name}
    >
      <div>
        <p className="font-medium">
          {metric.name}
          {metric.unit && (
            <span className="font-normal text-muted-foreground">
              {' '}
              ({metric.unit})
            </span>
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          {m.custom_metrics_athlete_by({ coach: metric.coachName })}
          {' · '}
          {latest
            ? m.custom_metrics_latest({
                value: formatCustomValue(latest.value, metric, getLocale()),
                date: formatDate(latest.date),
              })
            : m.custom_metrics_no_values()}
        </p>
      </div>
      {metric.values.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-sm">
          {metric.values
            .slice(-SHOWN_VALUES)
            .reverse()
            .map((entry) => (
              <li
                key={entry.date}
                className="flex items-center gap-1 rounded-md bg-muted py-1 pr-1 pl-2 tabular-nums"
              >
                <span className="text-muted-foreground">
                  {formatDate(entry.date)}
                </span>
                {formatCustomValue(entry.value, metric, getLocale())}
                {metric.athleteCanLog && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 max-md:size-11"
                    aria-label={`${m.delete_()} ${formatDate(entry.date)}`}
                    disabled={remove.isPending}
                    onClick={() =>
                      remove.mutate({
                        customMetricId: metric.customMetricId,
                        date: entry.date,
                      })
                    }
                  >
                    <X className="size-3.5" />
                  </Button>
                )}
              </li>
            ))}
        </ul>
      )}
      {metric.athleteCanLog && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-1">
            <Label htmlFor={`${id}-date`}>{m.date()}</Label>
            <Input
              id={`${id}-date`}
              type="date"
              value={date}
              max={format(new Date(), 'yyyy-MM-dd')}
              onChange={(event) => setDate(event.target.value)}
              className="w-40"
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${id}-value`}>
              {m.value()} {metric.unit && `(${metric.unit})`}
            </Label>
            <Input
              id={`${id}-value`}
              inputMode="decimal"
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="w-28"
            />
          </div>
          <Button
            type="submit"
            disabled={value === null || !date || save.isPending}
            isLoading={save.isPending}
          >
            {m.custom_metrics_log()}
          </Button>
        </form>
      )}
    </li>
  );
}

/** Measures the athlete's coaches defined: values, and logging if opened */
export function CoachMeasures({
  metrics,
}: {
  metrics: AthleteCustomMetricDto[];
}) {
  return (
    <ul className="max-w-2xl space-y-3" data-coach-measures>
      {metrics.map((metric) => (
        <MeasureCard key={metric.customMetricId} metric={metric} />
      ))}
    </ul>
  );
}
