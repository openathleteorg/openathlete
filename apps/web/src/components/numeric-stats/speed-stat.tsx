import { useGetLatestMetricsQuery } from '@/api/metric';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';

import {
  METRIC_TYPE,
  SpeedUnit,
  formatSpeed,
  formatSpeedUnit,
} from '@openathlete/shared';

import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

interface P {
  label: string;
  speed: number;
  unit?: SpeedUnit;
  athleteId?: number;
}

export function SpeedStat({ label, speed, unit, athleteId }: P) {
  const units = useUnits();
  const { data: latestMetrics = {} } = useGetLatestMetricsQuery(athleteId);
  const displayUnit = units.speedUnit(unit ?? 'min/km');

  // Convert speed to km/h for VMA comparison (VMA is stored in km/h)
  // speed is in m/s, so multiply by 3.6 to get km/h
  const speedKmh = speed * 3.6;
  const vma = latestMetrics[METRIC_TYPE.VMA]?.value;
  const percentOfVma =
    vma && vma > 0 ? Math.round((speedKmh / vma) * 100) : null;

  return (
    <Popover>
      <PopoverTrigger className="text-left">
        <div className="text-sm font-semibold">{label}</div>
        <div>
          {formatSpeed(speed, displayUnit, getLocale())}{' '}
          <span className="text-muted-foreground text-sm">
            {unit ? formatSpeedUnit(displayUnit) : units.perDistanceLabel}
          </span>
        </div>
      </PopoverTrigger>
      <PopoverContent>
        <div>
          {formatSpeed(speed, 'm/s', getLocale())}{' '}
          <span className="text-muted-foreground text-sm">
            {m.meters_per_second()}
          </span>
        </div>
        <div>
          {formatSpeed(speed, 'km/h', getLocale())}{' '}
          <span className="text-muted-foreground text-sm">
            {m.kilometers_per_hour()}
          </span>
        </div>
        <div>
          {formatSpeed(speed, 'mph', getLocale())}{' '}
          <span className="text-muted-foreground text-sm">
            {m.miles_per_hour()}
          </span>
        </div>
        {percentOfVma !== null && (
          <div>
            {percentOfVma}
            <span className="text-muted-foreground text-sm">
              {' '}
              {m.percent_of_vma()}
            </span>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
