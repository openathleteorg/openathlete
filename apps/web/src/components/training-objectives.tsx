import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { ChevronDown, Tags } from 'lucide-react';
import { useState } from 'react';

import {
  TRAINING_OBJECTIVES,
  type TrainingObjective,
} from '@openathlete/shared';

import { Badge } from './ui/badge';

const labels: Record<TrainingObjective, () => string> = {
  RECOVERY: m.objective_recovery,
  ENDURANCE: m.objective_endurance,
  TEMPO: m.objective_tempo,
  SWEET_SPOT: m.objective_sweet_spot,
  THRESHOLD: m.objective_threshold,
  VO2_MAX: m.objective_vo2_max,
  ANAEROBIC: m.objective_anaerobic,
  SPRINT: m.objective_sprint,
  STRENGTH: m.objective_strength,
  MOBILITY: m.objective_mobility,
  TECHNIQUE: m.objective_technique,
  CADENCE: m.objective_cadence,
  CLIMBING: m.objective_climbing,
};

interface Props {
  objectives?: TrainingObjective[];
}

export function TrainingObjectives({
  objectives,
  compact,
}: Props & { compact?: boolean }) {
  if (!objectives?.length) return null;
  return (
    <div
      role="group"
      aria-label={m.session_objectives()}
      className={
        compact ? 'w-full truncate px-1 text-xs' : 'flex flex-wrap gap-1'
      }
    >
      {compact
        ? objectives.map((key) => labels[key]()).join(' · ')
        : objectives.map((key) => (
            <Badge key={key} variant="secondary">
              {labels[key]()}
            </Badge>
          ))}
    </div>
  );
}

export function TrainingObjectivePicker({
  objectives = [],
  onChange,
}: Props & { onChange: (value: TrainingObjective[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2 px-3 py-2.5 text-sm font-medium"
      >
        <Tags className="size-4 text-muted-foreground" />
        {m.session_objectives()}
        <ChevronDown
          className={cn(
            'ml-auto size-4 text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {!open && !!objectives.length && (
        <div className="px-3 pb-3">
          <TrainingObjectives objectives={objectives} />
        </div>
      )}
      {open && (
        <div
          role="group"
          aria-label={m.session_objectives()}
          className="flex flex-wrap gap-1.5 border-t p-3"
        >
          {TRAINING_OBJECTIVES.map((key) => {
            const active = objectives.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onChange(
                    active
                      ? objectives.filter((item) => item !== key)
                      : [...objectives, key],
                  )
                }
                className={cn(
                  'min-h-11 rounded-full border px-3 text-sm font-medium transition-colors md:min-h-9',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'hover:bg-accent',
                )}
              >
                {labels[key]()}
              </button>
            );
          })}
          {!!objectives.length && (
            <button
              type="button"
              className="min-h-11 w-full text-left text-sm text-primary hover:underline md:min-h-9"
              onClick={() => onChange([])}
            >
              {m.session_objectives_clear()}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
