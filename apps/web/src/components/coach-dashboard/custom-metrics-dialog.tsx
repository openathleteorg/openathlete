import {
  useCreateCustomMetricMutation,
  useCustomMetricsQuery,
  useDeleteCustomMetricMutation,
  useUpdateCustomMetricMutation,
} from '@/api/custom-metric';
import { ConfirmAction } from '@/components/confirm-action/confirm-action';
import { useFeaturePaywall } from '@/components/supporter-perks/feature-paywall';
import { ButtonLock, FeatureGate } from '@/components/supporter-perks/locks';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import { isAxiosError } from 'axios';
import { Archive, ArchiveRestore, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  CUSTOM_METRIC_DIRECTIONS,
  CUSTOM_METRIC_TEMPLATES,
  CreateCustomMetricDto,
  CustomMetricDirection,
  CustomMetricDto,
  CustomMetricTemplateId,
  Feature,
} from '@openathlete/shared';

const TEMPLATE_NAMES: Record<CustomMetricTemplateId, () => string> = {
  skinfolds7: m.custom_template_skinfolds7,
  cmj: m.custom_template_cmj,
  grip: m.custom_template_grip,
  urine_color: m.custom_template_urine_color,
  waist: m.custom_template_waist,
  sprint30: m.custom_template_sprint30,
};

const DIRECTION_LABELS: Record<CustomMetricDirection, () => string> = {
  UP: m.custom_metrics_direction_up,
  DOWN: m.custom_metrics_direction_down,
  NEUTRAL: m.custom_metrics_direction_neutral,
};

const LIST_LABELS: Record<CustomMetricDirection, () => string> = {
  UP: m.custom_metrics_list_up,
  DOWN: m.custom_metrics_list_down,
  NEUTRAL: m.custom_metrics_list_neutral,
};

const EMPTY: CreateCustomMetricDto = {
  name: '',
  unit: '',
  direction: 'NEUTRAL',
  decimals: 1,
  athleteCanLog: false,
  template: null,
};

/** The API's code for a refused save, shown in the coach's words */
const errorMessage = (error: unknown) =>
  isAxiosError(error) && error.response?.data?.message === 'CUSTOM_METRIC_LIMIT'
    ? m.custom_metrics_limit()
    : m.custom_metrics_error();

/**
 * The coach's own measures: defining or changing one is the coach tool;
 * archiving and deleting stay free, since a lock never takes away what
 * already runs.
 */
export function CustomMetricsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const tool = useFeature(Feature.CUSTOM_METRICS);
  const paywall = useFeaturePaywall();
  const { data: metrics = [] } = useCustomMetricsQuery(open);
  const create = useCreateCustomMetricMutation();
  const update = useUpdateCustomMetricMutation();
  const remove = useDeleteCustomMetricMutation();
  const [form, setForm] = useState<CreateCustomMetricDto>(EMPTY);
  const [editing, setEditing] = useState<CustomMetricDto | null>(null);
  const [deleting, setDeleting] = useState<CustomMetricDto | null>(null);
  // The confirmation keeps its text while it fades out
  const lastDeleting = useRef<CustomMetricDto | null>(null);
  if (deleting) lastDeleting.current = deleting;

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY);
    setEditing(null);
  }, [open]);

  const startEdit = (metric: CustomMetricDto) => {
    if (tool.locked) {
      paywall.open(Feature.CUSTOM_METRICS, 'custom_metrics');
      return;
    }
    setEditing(metric);
    setForm({
      name: metric.name,
      unit: metric.unit,
      direction: metric.direction,
      decimals: metric.decimals,
      athleteCanLog: metric.athleteCanLog,
    });
  };

  const fromTemplate = (id: CustomMetricTemplateId) => {
    const template = CUSTOM_METRIC_TEMPLATES.find((entry) => entry.id === id);
    if (!template) return;
    setEditing(null);
    setForm({
      name: TEMPLATE_NAMES[id](),
      unit: template.unit,
      direction: template.direction,
      decimals: template.decimals,
      athleteCanLog: false,
      template: id,
    });
  };

  const reset = () => {
    setEditing(null);
    setForm(EMPTY);
  };

  const save = () => {
    const body = { ...form, name: form.name.trim(), unit: form.unit.trim() };
    const done = {
      onSuccess: reset,
      onError: (error: unknown) => toast.error(errorMessage(error)),
    };
    if (editing) {
      const { template: _template, ...changes } = body;
      update.mutate(
        { customMetricId: editing.customMetricId, body: changes },
        done,
      );
    } else {
      create.mutate(body, done);
    }
  };

  const saving = create.isPending || update.isPending;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
        data-custom-metrics
      >
        <DialogHeader>
          <DialogTitle>{m.custom_metrics_title()}</DialogTitle>
          <DialogDescription>
            {m.custom_metrics_description()}
          </DialogDescription>
        </DialogHeader>

        {metrics.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {m.custom_metrics_empty()}
          </p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {metrics.map((metric) => (
              <li
                key={metric.customMetricId}
                className="flex min-h-11 items-center gap-2 px-3 py-2"
                data-custom-metric={metric.name}
              >
                <div className="min-w-0 flex-1 text-sm">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {metric.name}
                    {metric.unit && (
                      <span className="text-muted-foreground font-normal">
                        ({metric.unit})
                      </span>
                    )}
                    {metric.archived && (
                      <Badge variant="secondary">
                        {m.custom_metrics_archived()}
                      </Badge>
                    )}
                  </span>
                  <span className="text-muted-foreground block">
                    {LIST_LABELS[metric.direction]()} ·{' '}
                    {m.custom_metrics_values({ count: metric.valueCount })}
                  </span>
                </div>
                {!tool.hidden && !metric.archived && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="max-md:size-11"
                    aria-label={m.custom_metrics_edit({ name: metric.name })}
                    onClick={() => startEdit(metric)}
                  >
                    <Pencil className="size-4" />
                    {tool.locked && (
                      <ButtonLock feature={Feature.CUSTOM_METRICS} />
                    )}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="max-md:size-11"
                  aria-label={
                    metric.archived
                      ? m.custom_metrics_unarchive()
                      : m.custom_metrics_archive()
                  }
                  title={
                    metric.archived
                      ? m.custom_metrics_unarchive()
                      : m.custom_metrics_archive()
                  }
                  disabled={update.isPending}
                  onClick={() =>
                    update.mutate(
                      {
                        customMetricId: metric.customMetricId,
                        body: { archived: !metric.archived },
                      },
                      { onError: (error) => toast.error(errorMessage(error)) },
                    )
                  }
                >
                  {metric.archived ? (
                    <ArchiveRestore className="size-4" />
                  ) : (
                    <Archive className="size-4" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="max-md:size-11"
                  aria-label={m.delete_()}
                  title={m.delete_()}
                  onClick={() => setDeleting(metric)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <FeatureGate feature={Feature.CUSTOM_METRICS} place="custom_metrics">
          <div className="space-y-3 rounded-xl border p-3">
            <p className="text-sm font-medium">
              {editing
                ? m.custom_metrics_edit({ name: editing.name })
                : m.custom_metrics_new()}
            </p>
            {!editing && (
              <div className="space-y-2">
                <p className="text-muted-foreground text-sm">
                  {m.custom_metrics_templates()}
                </p>
                <div className="flex flex-wrap gap-2">
                  {CUSTOM_METRIC_TEMPLATES.map((template) => (
                    <Button
                      key={template.id}
                      variant={
                        form.template === template.id ? 'default' : 'outline'
                      }
                      size="sm"
                      aria-pressed={form.template === template.id}
                      onClick={() => fromTemplate(template.id)}
                      data-custom-template={template.id}
                    >
                      {TEMPLATE_NAMES[template.id]()}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
              <div className="grid gap-2">
                <Label htmlFor="custom-metric-name">{m.name()}</Label>
                <Input
                  id="custom-metric-name"
                  value={form.name}
                  maxLength={60}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="custom-metric-unit">{m.unit()}</Label>
                <Input
                  id="custom-metric-unit"
                  value={form.unit}
                  maxLength={12}
                  onChange={(event) =>
                    setForm({ ...form, unit: event.target.value })
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
              <div className="grid gap-2">
                <Label>{m.custom_metrics_direction()}</Label>
                <Select
                  value={form.direction}
                  onValueChange={(direction) =>
                    setForm({
                      ...form,
                      direction: direction as CustomMetricDirection,
                    })
                  }
                >
                  <SelectTrigger
                    className="w-full min-w-0"
                    aria-label={m.custom_metrics_direction()}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CUSTOM_METRIC_DIRECTIONS.map((direction) => (
                      <SelectItem key={direction} value={direction}>
                        {DIRECTION_LABELS[direction]()}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{m.custom_metrics_decimals()}</Label>
                <Select
                  value={String(form.decimals)}
                  onValueChange={(decimals) =>
                    setForm({ ...form, decimals: Number(decimals) })
                  }
                >
                  <SelectTrigger aria-label={m.custom_metrics_decimals()}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0, 1, 2, 3].map((decimals) => (
                      <SelectItem key={decimals} value={String(decimals)}>
                        {decimals}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex min-h-11 items-center justify-between gap-3">
              <label
                htmlFor="custom-metric-athlete"
                className="min-w-0 text-sm"
              >
                <span className="block font-medium">
                  {m.custom_metrics_athlete_can_log()}
                </span>
                <span className="text-muted-foreground block">
                  {m.custom_metrics_athlete_can_log_description()}
                </span>
              </label>
              <Switch
                id="custom-metric-athlete"
                checked={form.athleteCanLog}
                onCheckedChange={(athleteCanLog) =>
                  setForm({ ...form, athleteCanLog })
                }
              />
            </div>
            <div className="flex justify-end gap-2">
              {editing && (
                <Button variant="outline" onClick={reset}>
                  {m.cancel()}
                </Button>
              )}
              <Button
                onClick={save}
                disabled={!form.name.trim() || saving}
                isLoading={saving}
              >
                {editing ? m.save() : m.custom_metrics_create()}
              </Button>
            </div>
          </div>
        </FeatureGate>

        <ConfirmAction
          open={deleting !== null}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            deleting &&
            remove.mutate(deleting.customMetricId, {
              onSuccess: () => setDeleting(null),
              onError: (error) => toast.error(errorMessage(error)),
            })
          }
          title={m.custom_metrics_delete_title({
            name: lastDeleting.current?.name ?? '',
          })}
          message={m.custom_metrics_delete_message({
            count: lastDeleting.current?.valueCount ?? 0,
          })}
          confirmText={m.delete_()}
          isLoading={remove.isPending}
        />
      </DialogContent>
    </Dialog>
  );
}
