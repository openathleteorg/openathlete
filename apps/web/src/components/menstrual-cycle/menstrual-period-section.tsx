import {
  useCreateMenstrualPeriodMutation,
  useDeleteMenstrualPeriodMutation,
  useUpdateMenstrualPeriodMutation,
} from '@/api/menstrual-cycle';
import { ConfirmAction } from '@/components/confirm-action';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { zodResolver } from '@hookform/resolvers/zod';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  MENSTRUAL_MAX_PERIOD_DAYS,
  MENSTRUAL_OPEN_PERIOD_DAYS,
  MenstrualPeriodDto,
  menstrualPeriodOn,
} from '@openathlete/shared';

import { periodErrorMessage } from './menstrual-labels';

const shortDay = (key: string) =>
  parseISO(key).toLocaleDateString(getDateLocale(getLocale()), {
    day: 'numeric',
    month: 'long',
  });

/** The period that covers `day`, or the way to log one from that day on */
export function MenstrualPeriodSection({
  day,
  periods,
}: {
  day: string;
  periods: MenstrualPeriodDto[];
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const create = useCreateMenstrualPeriodMutation();
  const update = useUpdateMenstrualPeriodMutation();
  const remove = useDeleteMenstrualPeriodMutation();
  const period = menstrualPeriodOn(periods, day);
  const busy = create.isPending || update.isPending || remove.isPending;
  // The form shows its own
  const error = create.error ?? remove.error ?? (editing ? null : update.error);

  return (
    <section className="space-y-3" data-menstrual-period>
      <h3 className="text-sm font-medium">{m.menstrual_period_title()}</h3>
      {!period ? (
        <Button
          variant="outline"
          className="min-h-11"
          disabled={busy}
          isLoading={create.isPending}
          onClick={() => create.mutate({ startDate: day })}
        >
          {m.menstrual_period_start()}
        </Button>
      ) : editing ? (
        <PeriodDatesForm
          period={period}
          isPending={update.isPending}
          error={update.error}
          onCancel={() => {
            update.reset();
            setEditing(false);
          }}
          onSubmit={(dates) =>
            update.mutate(
              { menstrualPeriodId: period.menstrualPeriodId, ...dates },
              { onSuccess: () => setEditing(false) },
            )
          }
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {period.endDate
              ? m.menstrual_period_range({
                  start: shortDay(period.startDate),
                  end: shortDay(period.endDate),
                })
              : `${m.menstrual_period_since({ start: shortDay(period.startDate) })} ${m.menstrual_period_open_hint({ days: MENSTRUAL_OPEN_PERIOD_DAYS })}`}
          </p>
          <div className="flex flex-wrap gap-2">
            {!period.endDate && (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={busy}
                isLoading={update.isPending}
                onClick={() =>
                  update.mutate({
                    menstrualPeriodId: period.menstrualPeriodId,
                    endDate: day,
                  })
                }
              >
                {m.menstrual_period_end()}
              </Button>
            )}
            <Button
              variant="ghost"
              className="min-h-11"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              {m.menstrual_period_edit()}
            </Button>
            <Button
              variant="ghost"
              className="min-h-11 text-destructive-foreground"
              disabled={busy}
              onClick={() => setDeleting(true)}
            >
              {m.menstrual_period_delete()}
            </Button>
          </div>
          <ConfirmAction
            sensitive
            open={deleting}
            onClose={() => setDeleting(false)}
            onConfirm={() =>
              remove.mutate(period.menstrualPeriodId, {
                onSettled: () => setDeleting(false),
              })
            }
            title={m.menstrual_period_delete()}
            message={m.menstrual_period_delete_confirm()}
            confirmText={m.delete_()}
            isLoading={remove.isPending}
          />
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {periodErrorMessage(error)}
        </p>
      )}
    </section>
  );
}

const datesSchema = (today: string) =>
  z
    .object({ startDate: z.string(), endDate: z.string() })
    .superRefine(({ startDate, endDate }, ctx) => {
      const refuse = (path: 'startDate' | 'endDate', message: string) =>
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
      if (!startDate) return refuse('startDate', m.menstrual_period_no_start());
      if (startDate > today)
        return refuse('startDate', m.menstrual_period_future());
      if (!endDate) return;
      if (endDate > today) refuse('endDate', m.menstrual_period_future());
      else if (endDate < startDate)
        refuse('endDate', m.menstrual_period_order());
      else if (
        differenceInCalendarDays(parseISO(endDate), parseISO(startDate)) >=
        MENSTRUAL_MAX_PERIOD_DAYS
      )
        refuse(
          'endDate',
          m.menstrual_period_too_long({ days: MENSTRUAL_MAX_PERIOD_DAYS }),
        );
    });

function PeriodDatesForm({
  period,
  isPending,
  error,
  onCancel,
  onSubmit,
}: {
  period: MenstrualPeriodDto;
  isPending: boolean;
  error: Error | null;
  onCancel: () => void;
  onSubmit: (dates: { startDate: string; endDate: string | null }) => void;
}) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(datesSchema(today)),
    defaultValues: {
      startDate: period.startDate,
      endDate: period.endDate ?? '',
    },
  });
  const fieldError =
    errors.startDate?.message ??
    errors.endDate?.message ??
    (error ? periodErrorMessage(error) : undefined);

  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={handleSubmit(({ startDate, endDate }) =>
        onSubmit({ startDate, endDate: endDate || null }),
      )}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="menstrual-start">
            {m.menstrual_period_first_day()}
          </Label>
          <Input
            id="menstrual-start"
            type="date"
            max={today}
            className="h-11"
            aria-invalid={!!errors.startDate}
            {...register('startDate')}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="menstrual-end">{m.menstrual_period_last_day()}</Label>
          <Input
            id="menstrual-end"
            type="date"
            max={today}
            className="h-11"
            aria-invalid={!!errors.endDate}
            aria-describedby="menstrual-end-hint"
            {...register('endDate')}
          />
        </div>
      </div>
      <p id="menstrual-end-hint" className="text-sm text-muted-foreground">
        {m.menstrual_period_last_day_hint()}
      </p>
      {fieldError && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {fieldError}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" className="min-h-11" isLoading={isPending}>
          {m.menstrual_period_save()}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          disabled={isPending}
          onClick={onCancel}
        >
          {m.cancel()}
        </Button>
      </div>
    </form>
  );
}
