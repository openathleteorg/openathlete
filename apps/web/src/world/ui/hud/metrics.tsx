import { cn } from '@/utils/shadcn';
import type { ReactNode } from 'react';

export interface HudMetric {
  label: string;
  value: ReactNode;
  unit?: string;
  /** The label's colour, for the heart */
  tone?: string;
}

/** A row of figures in one panel: label under, unit beside, digits fixed */
export function MetricsPanel({
  metrics,
  className,
}: {
  metrics: HudMetric[];
  className?: string;
}) {
  return (
    <dl className={cn('w-metrics', className)}>
      {metrics.map((metric) => (
        <div key={metric.label} className="w-metric flex flex-col-reverse">
          <dt style={metric.tone ? { color: metric.tone } : undefined}>
            {metric.label}
          </dt>
          <dd>
            {metric.value}
            {metric.unit && <small>{metric.unit}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
