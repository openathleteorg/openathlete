import { m } from '@/paraglide/messages';

import {
  METRIC_TYPE,
  UnitSystem,
  localSpeedUnit,
  metricDisplayUnit,
} from '@openathlete/shared';

/** Stored as a speed in km/h, and read and typed as a pace: 15.06 is 3:59/km */
export const isPaceMetric = (type: METRIC_TYPE) =>
  type === METRIC_TYPE.PACE_THRESHOLD;

/** Translate display units without changing stored values or API units. */
export function getMetricUnit(
  type: METRIC_TYPE,
  unitSystem: UnitSystem = 'METRIC',
): string {
  const unit = isPaceMetric(type)
    ? localSpeedUnit('min/km', unitSystem)
    : metricDisplayUnit(type, unitSystem);
  switch (unit) {
    case 'bpm':
      return m.bpm();
    case 'steps':
      return m.unit_steps();
    case 'floors':
      return m.unit_floors();
    case 'years':
      return m.unit_years();
    case 'breaths/min':
      return m.unit_breaths_per_minute();
    case 'pts':
      return m.unit_points();
    default:
      return unit;
  }
}
