import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import {
  useBulkLatestQuery,
  useSaveBulkMeasuresMutation,
  useUndoBulkMeasuresMutation,
} from '@/api/bulk-measures';
import { useCustomMetricsQuery } from '@/api/custom-metric';
import { useGroupFilterOptions } from '@/components/clubs/use-group-filter';
import { formatCustomValue } from '@/components/coach-dashboard/coach-dashboard-format';
import { useCoachDashboardSettings } from '@/components/coach-dashboard/use-coach-dashboard-settings';
import { ConfirmAction } from '@/components/confirm-action/confirm-action';
import {
  formatMetricValue,
  hasOwnUnit,
} from '@/components/metrics/metric-stats';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageTitle } from '@/components/ui/page-title';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAppBar } from '@/hooks/use-app-bar';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { getMetricUnit } from '@/utils/metric-unit';
import { cn } from '@/utils/shadcn';
import { format } from 'date-fns';
import { Bookmark, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  BulkMeasuresResultDto,
  CustomMetricDto,
  MAX_BULK_KEYS,
  METRIC_TYPE,
  SaveBulkMeasuresDto,
  customMetricKey,
  metricToDisplay,
  parseCustomMetricKey,
} from '@openathlete/shared';

import {
  BULK_METRIC_TYPES,
  CellCheck,
  checkCell,
  parsePaste,
} from './bulk-measures-grid';

const DRAFT_KEY = 'openathlete:bulk-measures-draft';

type Draft = {
  date: string;
  group: string;
  keys: string[];
  values: Record<string, string>;
};

const today = () => format(new Date(), 'yyyy-MM-dd');

// A closed tab, a reload or a detour keeps what was typed until it is saved
function readDraft(): Draft {
  try {
    const stored = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null');
    if (stored && Array.isArray(stored.keys)) return stored as Draft;
  } catch {
    // A broken draft starts a new one
  }
  return {
    date: today(),
    group: 'all',
    keys: [METRIC_TYPE.WEIGHT],
    values: {},
  };
}

const cellId = (athleteId: number, key: string) => `${athleteId}:${key}`;

export function BulkMeasuresView() {
  const { unitSystem } = useUnits();
  const appBar = useMemo(() => ({ title: m.bulk_button(), back: true }), []);
  useAppBar(appBar);
  const locale = getLocale();
  const [draft, setDraft] = useState<Draft>(readDraft);
  useEffect(() => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [draft]);
  const { date, group, keys, values } = draft;
  const update = (change: Partial<Draft>) =>
    setDraft((current) => ({ ...current, ...change }));

  const { data: coached = [] } = useGetMyCoachedAthletesQuery();
  const groupOptions = useGroupFilterOptions();
  const selectedGroup = groupOptions.find((option) => option.value === group);
  const { data: customMetrics = [] } = useCustomMetricsQuery();
  const custom = new Map<string, CustomMetricDto>(
    customMetrics
      .filter((metric) => !metric.archived)
      .map((metric) => [customMetricKey(metric.customMetricId), metric]),
  );
  const { settings, updateSettings } = useCoachDashboardSettings();

  const athletes = useMemo(
    () =>
      coached
        .filter(
          (athlete) =>
            !selectedGroup || selectedGroup.athleteIds.has(athlete.athleteId),
        )
        .map((athlete) => ({
          athleteId: athlete.athleteId,
          name: `${athlete.user?.firstName ?? ''} ${athlete.user?.lastName ?? ''}`.trim(),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, locale)),
    [coached, selectedGroup, locale],
  );
  // Club athletes the coach does not follow: their values stay theirs
  const linkedIds = new Set(coached.map((athlete) => athlete.athleteId));
  const unlinked = selectedGroup
    ? [...selectedGroup.athleteIds].filter((id) => !linkedIds.has(id)).length
    : 0;

  const { data: latest } = useBulkLatestQuery(keys);

  const label = (key: string) =>
    custom.get(key)?.name ?? metricTypeLabelMap[key as METRIC_TYPE] ?? key;
  const unit = (key: string) => {
    const metric = custom.get(key);
    if (metric) return metric.unit;
    const type = key as METRIC_TYPE;
    return hasOwnUnit(type) ? '' : getMetricUnit(type, unitSystem);
  };
  const formatValue = (key: string, value: number) => {
    const metric = custom.get(key);
    return metric
      ? formatCustomValue(value, metric, locale)
      : `${formatMetricValue(key as METRIC_TYPE, value, unitSystem)} ${unit(key)}`.trim();
  };
  // Deltas read in the coach's units, as they typed the value
  const toDisplay = (key: string, value: number) =>
    parseCustomMetricKey(key) !== null
      ? value
      : metricToDisplay(key as METRIC_TYPE, value, unitSystem);

  const checks = new Map<string, CellCheck>();
  for (const athlete of athletes) {
    for (const key of keys) {
      const id = cellId(athlete.athleteId, key);
      checks.set(
        id,
        checkCell(key, values[id] ?? '', unitSystem, custom.get(key)?.template),
      );
    }
  }
  const filled = [...checks.values()].filter((check) => check.kind === 'value');
  const invalid = [...checks.values()].some(
    (check) => check.kind === 'invalid',
  );

  const offered = [...BULK_METRIC_TYPES.map(String), ...custom.keys()].filter(
    (key) => !keys.includes(key),
  );

  const save = useSaveBulkMeasuresMutation();
  const undo = useUndoBulkMeasuresMutation();
  const [deviceCells, setDeviceCells] = useState<
    SaveBulkMeasuresDto['cells'] | null
  >(null);

  const afterSave = (
    result: BulkMeasuresResultDto,
    sent: SaveBulkMeasuresDto['cells'],
  ) => {
    const saved = result.cells.filter((cell) => cell.status === 'saved');
    const forbidden = result.cells.filter(
      (cell) => cell.status === 'forbidden',
    ).length;
    const device = sent.filter((cell) =>
      result.cells.some(
        (other) =>
          other.status === 'device' &&
          other.athleteId === cell.athleteId &&
          other.key === cell.key,
      ),
    );
    // What reached the server leaves the grid; device values wait for a choice
    const kept = new Set(
      device.map((cell) => cellId(cell.athleteId, cell.key)),
    );
    setDraft((current) => ({
      ...current,
      values: Object.fromEntries(
        Object.entries(current.values).filter(([id]) => kept.has(id)),
      ),
    }));
    if (forbidden) toast.warning(m.bulk_forbidden({ count: forbidden }));
    if (result.batchId !== null && saved.length) {
      const batchId = result.batchId;
      toast.success(m.bulk_saved({ count: saved.length }), {
        duration: 10_000,
        action: {
          label: m.bulk_undo(),
          onClick: () =>
            undo.mutate(batchId, {
              onSuccess: () => toast.success(m.bulk_undone()),
              onError: () => toast.error(m.bulk_undo_failed()),
            }),
        },
      });
    } else if (!device.length && !forbidden) {
      toast.info(m.bulk_nothing_saved());
    }
    if (device.length) setDeviceCells(device);
  };

  const submit = (
    cells: SaveBulkMeasuresDto['cells'],
    overwriteDevice: boolean,
  ) =>
    save.mutate(
      { date, overwriteDevice, cells },
      {
        onSuccess: (result) => {
          if (overwriteDevice) setDeviceCells(null);
          afterSave(result, cells);
        },
        onError: () => toast.error(m.custom_metrics_error()),
      },
    );

  const onSave = () => {
    if (invalid) {
      toast.error(m.bulk_fix_invalid());
      return;
    }
    const cells: SaveBulkMeasuresDto['cells'] = [];
    for (const athlete of athletes) {
      for (const key of keys) {
        const check = checks.get(cellId(athlete.athleteId, key));
        if (check?.kind === 'value')
          cells.push({ athleteId: athlete.athleteId, key, value: check.value });
      }
    }
    if (cells.length) submit(cells, false);
  };

  // Arrows move like a spreadsheet; Enter goes down, Shift+Enter up
  const focusCell = (row: number, column: number) =>
    document
      .querySelector<HTMLInputElement>(`[data-bulk-cell="${row}-${column}"]`)
      ?.focus();
  const onKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
    row: number,
    column: number,
  ) => {
    const input = event.currentTarget;
    const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
    const atEnd = input.selectionStart === input.value.length;
    const moves: Record<string, [number, number] | null> = {
      ArrowUp: [row - 1, column],
      ArrowDown: [row + 1, column],
      Enter: event.shiftKey ? [row - 1, column] : [row + 1, column],
      ArrowLeft: atStart ? [row, column - 1] : null,
      ArrowRight: atEnd ? [row, column + 1] : null,
    };
    const target = moves[event.key];
    if (!target) return;
    event.preventDefault();
    focusCell(target[0], target[1]);
  };

  // A block copied from a spreadsheet fills the grid from this cell
  const onPaste = (
    event: React.ClipboardEvent<HTMLInputElement>,
    row: number,
    column: number,
  ) => {
    const text = event.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text)) return;
    event.preventDefault();
    const next = { ...values };
    parsePaste(text).forEach((cells, rowOffset) => {
      const athlete = athletes[row + rowOffset];
      if (!athlete) return;
      cells.forEach((cell, columnOffset) => {
        const key = keys[column + columnOffset];
        if (key) next[cellId(athlete.athleteId, key)] = cell.trim();
      });
    });
    update({ values: next });
  };

  const [presetName, setPresetName] = useState('');
  const savePreset = () => {
    const name = presetName.trim();
    if (!name) return;
    updateSettings((current) => ({
      ...current,
      measurePresets: [
        ...current.measurePresets.filter((preset) => preset.name !== name),
        { name, group: group === 'all' ? null : group, athleteIds: [], keys },
      ].slice(-20),
    }));
    setPresetName('');
  };
  const deletePreset = (name: string) =>
    updateSettings((current) => ({
      ...current,
      measurePresets: current.measurePresets.filter(
        (preset) => preset.name !== name,
      ),
    }));

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <div>
        <PageTitle desktopOnly>{m.bulk_button()}</PageTitle>
        {/* About arrows, Enter and pasting: a keyboard's business */}
        <p className="text-muted-foreground max-w-2xl max-md:hidden">
          {m.bulk_description()}
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          {m.date()}
          <Input
            type="date"
            className="w-44"
            value={date}
            max={format(new Date(Date.now() + 86_400_000), 'yyyy-MM-dd')}
            onChange={(event) =>
              event.target.value && update({ date: event.target.value })
            }
            data-bulk-date
          />
        </label>
        {groupOptions.length > 0 && (
          <Select
            value={group}
            onValueChange={(value) => update({ group: value })}
          >
            <SelectTrigger
              className="w-56 max-w-full"
              aria-label={m.groups_filter_label()}
              data-bulk-group
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{m.groups_filter_all()}</SelectItem>
              {groupOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" data-bulk-presets>
              <Bookmark className="h-4 w-4" />
              {m.bulk_presets()}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 space-y-2">
            {settings.measurePresets.map((preset) => (
              <div key={preset.name} className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  className="min-h-11 flex-1 justify-start truncate"
                  data-bulk-preset={preset.name}
                  onClick={() =>
                    update({
                      keys: preset.keys.slice(0, MAX_BULK_KEYS),
                      group:
                        preset.group &&
                        groupOptions.some(
                          (option) => option.value === preset.group,
                        )
                          ? preset.group
                          : 'all',
                    })
                  }
                >
                  {preset.name}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  aria-label={m.bulk_preset_delete({ name: preset.name })}
                  onClick={() => deletePreset(preset.name)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <form
              className="flex gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                savePreset();
              }}
            >
              <Input
                value={presetName}
                maxLength={60}
                placeholder={m.bulk_preset_name()}
                aria-label={m.bulk_preset_save()}
                onChange={(event) => setPresetName(event.target.value)}
              />
              <Button
                type="submit"
                variant="outline"
                disabled={!presetName.trim()}
              >
                {m.save()}
              </Button>
            </form>
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex flex-wrap items-center gap-2" data-bulk-keys>
        <span className="text-sm font-medium">
          {m.bulk_measures({ count: keys.length })}
        </span>
        {keys.map((key) => (
          <span
            key={key}
            className="bg-muted flex items-center gap-1 rounded-full py-1 pr-1 pl-3 text-sm"
          >
            {label(key)}
            <button
              type="button"
              className="hover:bg-background relative flex size-7 items-center after:absolute after:-inset-2 justify-center rounded-full"
              aria-label={m.bulk_remove_measure({ name: label(key) })}
              onClick={() =>
                update({ keys: keys.filter((other) => other !== key) })
              }
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        {keys.length < MAX_BULK_KEYS && offered.length > 0 && (
          <Select
            value=""
            onValueChange={(key) => update({ keys: [...keys, key] })}
          >
            <SelectTrigger className="w-auto" data-bulk-add-key>
              <Plus className="h-4 w-4" />
              {m.bulk_add_measure()}
            </SelectTrigger>
            <SelectContent>
              {offered.map((key) => (
                <SelectItem key={key} value={key}>
                  {label(key)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {unlinked > 0 && (
        <p className="text-muted-foreground text-sm" data-bulk-unlinked>
          {m.bulk_unlinked({ count: unlinked })}
        </p>
      )}

      {keys.length === 0 ? (
        <p className="text-muted-foreground text-sm">{m.bulk_no_measure()}</p>
      ) : (
        <div className="max-w-full self-start overflow-x-auto rounded-lg border">
          <table className="border-collapse text-sm" data-bulk-grid>
            <thead>
              <tr className="bg-muted/50">
                <th
                  scope="col"
                  className="bg-muted sticky left-0 z-10 px-3 py-2 text-left font-medium"
                >
                  {m.athlete()}
                </th>
                {keys.map((key) => (
                  <th
                    key={key}
                    scope="col"
                    className="min-w-32 px-3 py-2 text-left md:min-w-40 font-medium whitespace-nowrap"
                  >
                    {label(key)}
                    {unit(key) && (
                      <span className="text-muted-foreground font-normal">
                        {' '}
                        ({unit(key)})
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {athletes.map((athlete, row) => (
                <tr key={athlete.athleteId} className="border-t">
                  <th
                    scope="row"
                    className="bg-background sticky left-0 z-10 max-w-32 min-w-28 truncate md:max-w-48 md:min-w-36 px-3 pt-4 text-left align-top font-normal md:pt-3"
                  >
                    {athlete.name}
                  </th>
                  {keys.map((key, column) => {
                    const id = cellId(athlete.athleteId, key);
                    const check = checks.get(id);
                    const last = latest?.[athlete.athleteId]?.[key];
                    const delta =
                      check?.kind === 'value' && last
                        ? toDisplay(key, check.value) -
                          toDisplay(key, last.value)
                        : null;
                    const hint =
                      check?.kind === 'invalid'
                        ? m.bulk_invalid()
                        : check?.kind === 'value' && check.unusual
                          ? m.bulk_unusual()
                          : null;
                    return (
                      <td key={key} className="px-2 pt-1.5 align-top">
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          className={cn(
                            'h-11 md:h-9',
                            check?.kind === 'invalid' && 'border-destructive',
                            check?.kind === 'value' &&
                              check.unusual &&
                              'border-oa-warning',
                          )}
                          aria-label={m.bulk_cell_label({
                            measure: label(key),
                            athlete: athlete.name,
                          })}
                          aria-invalid={check?.kind === 'invalid'}
                          aria-describedby={hint ? `${id}-hint` : undefined}
                          value={values[id] ?? ''}
                          data-bulk-cell={`${row}-${column}`}
                          onChange={(event) =>
                            update({
                              values: { ...values, [id]: event.target.value },
                            })
                          }
                          onKeyDown={(event) => onKeyDown(event, row, column)}
                          onPaste={(event) => onPaste(event, row, column)}
                        />
                        <div className="text-muted-foreground mt-0.5 min-h-4 text-xs">
                          {hint ? (
                            <span
                              id={`${id}-hint`}
                              className={
                                check?.kind === 'invalid'
                                  ? 'text-destructive'
                                  : 'text-oa-warning'
                              }
                            >
                              {hint}
                            </span>
                          ) : last ? (
                            <span>
                              {m.bulk_last({
                                value: formatValue(key, last.value),
                              })}
                              {delta !== null && delta !== 0 && (
                                <>
                                  {' · '}
                                  {delta > 0 ? '+' : '−'}
                                  {Math.abs(delta).toLocaleString(locale, {
                                    maximumFractionDigits: 1,
                                  })}
                                </>
                              )}
                            </span>
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex justify-end">
        <Button
          onClick={onSave}
          disabled={filled.length === 0}
          isLoading={save.isPending}
          data-bulk-save
        >
          {m.bulk_save({ count: filled.length })}
        </Button>
      </div>

      <ConfirmAction
        open={deviceCells !== null}
        onClose={() => {
          // Keeping the device's values: the typed ones leave the grid
          const dropped = new Set(
            (deviceCells ?? []).map((cell) => cellId(cell.athleteId, cell.key)),
          );
          setDraft((current) => ({
            ...current,
            values: Object.fromEntries(
              Object.entries(current.values).filter(([id]) => !dropped.has(id)),
            ),
          }));
          setDeviceCells(null);
        }}
        onConfirm={() => deviceCells && submit(deviceCells, true)}
        title={m.bulk_device_title()}
        message={m.bulk_device_message({ count: deviceCells?.length ?? 0 })}
        confirmText={m.bulk_device_replace()}
        cancelText={m.bulk_device_keep()}
        isLoading={save.isPending}
      />
    </div>
  );
}
