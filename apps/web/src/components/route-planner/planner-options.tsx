import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { type ReactNode, useId } from 'react';

import { PREFERRED_SURFACES, TERRAINS } from '@openathlete/shared';

import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import {
  type InvalidField,
  type PlannerSettings,
  isPicky,
} from './planner-settings';
import { SURFACE_STYLES } from './surfaces';

type Props = {
  settings: PlannerSettings;
  onChange: (settings: PlannerSettings) => void;
  invalid: InvalidField | null;
  /** The route follows given points: wishes are only checked */
  fixed: boolean;
};

/** Which ways to prefer, and how hilly the route may be */
export function PlannerOptions({ settings, onChange, invalid, fixed }: Props) {
  const units = useUnits();
  const terrainId = useId();
  const gradeId = useId();
  const set = (change: Partial<PlannerSettings>) =>
    onChange({ ...settings, ...change });

  /** 10 m per km, as the user reads it */
  const climb = (metresPerKm: number) =>
    units.elevation(metresPerKm / units.distanceValue(1000));
  const perDistance = `${units.elevationLabel}/${units.distanceUnit}`;
  const terrainLabels = {
    any: m.route_plan_terrain_any(),
    flat: `${m.route_plan_terrain_flat()} (≤ ${climb(10)} ${perDistance})`,
    rolling: `${m.route_plan_terrain_rolling()} (${climb(10)}–${climb(20)} ${perDistance})`,
    hilly: `${m.route_plan_terrain_hilly()} (≥ ${climb(20)} ${perDistance})`,
    custom: m.route_plan_terrain_custom(),
  };

  return (
    <>
      <Group title={m.route_plan_paths()}>
        <Check
          label={m.route_plan_green()}
          checked={settings.green}
          onChange={(green) => set({ green })}
        />
        <Check
          label={m.route_plan_quiet()}
          checked={settings.quiet}
          onChange={(quiet) => set({ quiet })}
        />
        <Check
          label={m.route_plan_trail()}
          checked={settings.trail}
          onChange={(trail) => set({ trail })}
        />
      </Group>

      <Group title={m.route_plan_surfaces()}>
        {PREFERRED_SURFACES.map((group) => (
          <Check
            key={group}
            label={
              <>
                <span
                  className={cn(
                    'size-2.5 shrink-0 rounded-full',
                    SURFACE_STYLES[group].fill,
                  )}
                />
                {SURFACE_STYLES[group].label()}
              </>
            }
            checked={settings.surfaces.includes(group)}
            onChange={(checked) =>
              set({
                surfaces: checked
                  ? [...settings.surfaces, group]
                  : settings.surfaces.filter((other) => other !== group),
              })
            }
          />
        ))}
      </Group>

      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor={terrainId}>{m.route_plan_terrain()}</Label>
          <Select
            value={settings.terrain}
            onValueChange={(terrain) =>
              set({ terrain: terrain as PlannerSettings['terrain'] })
            }
          >
            <SelectTrigger id={terrainId} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {([...TERRAINS, 'custom'] as const).map((terrain) => (
                <SelectItem key={terrain} value={terrain}>
                  {terrainLabels[terrain]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {settings.terrain === 'custom' && (
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['minAscent', m.min()],
                ['maxAscent', m.max()],
              ] as const
            ).map(([key, text]) => (
              <Input
                key={key}
                inputMode="decimal"
                placeholder={`${text} (${units.elevationLabel})`}
                aria-label={`${m.elevation_gain()} (${units.elevationLabel}), ${text}`}
                aria-invalid={invalid === 'ascent'}
                value={settings[key]}
                onChange={(event) => set({ [key]: event.target.value })}
              />
            ))}
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={gradeId}>{m.route_plan_max_grade()}</Label>
          <Input
            id={gradeId}
            inputMode="decimal"
            placeholder={m.route_plan_terrain_any()}
            aria-invalid={invalid === 'maxGrade'}
            value={settings.maxGrade}
            onChange={(event) => set({ maxGrade: event.target.value })}
          />
        </div>
      </div>
      {isPicky(settings) && (
        <p className="text-sm text-muted-foreground">
          {fixed ? m.route_plan_fixed_hint() : m.route_plan_compare_hint()}
        </p>
      )}
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{title}</legend>
      <div className="grid grid-cols-2 gap-x-3">{children}</div>
    </fieldset>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
      <Checkbox
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
      />
      {label}
    </label>
  );
}
