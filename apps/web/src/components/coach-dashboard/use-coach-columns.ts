import { useCustomMetricsQuery } from '@/api/custom-metric';
import { useFeature } from '@/hooks/use-feature';

import {
  COACH_DASHBOARD_COLUMNS,
  CoachDashboardColumn,
  CustomMetricDto,
  Feature,
} from '@openathlete/shared';

import { useCoachDashboardSettings } from './use-coach-dashboard-settings';

/** The figures a coach follows: those on offer, and those they chose */
export function useCoachColumns() {
  const { settings, updateSettings } = useCoachDashboardSettings();
  const readinessTool = useFeature(Feature.COACH_READINESS);
  // Hidden where the tool is not sold: no column, no lock
  const { data: customMetrics = [] } = useCustomMetricsQuery();
  // The coach's measures follow the built-in columns; archived ones leave
  const customColumns = new Map<CoachDashboardColumn, CustomMetricDto>(
    customMetrics
      .filter((metric) => !metric.archived)
      .map((metric) => [`custom:${metric.customMetricId}`, metric]),
  );
  const offeredColumns: CoachDashboardColumn[] = [
    ...COACH_DASHBOARD_COLUMNS.filter(
      (column) => column !== 'readiness' || !readinessTool.hidden,
    ),
    ...customColumns.keys(),
  ];
  // Kept in the order of the full list, whatever the order of the clicks
  const columns = offeredColumns.filter((column) =>
    settings.columns.includes(column),
  );
  return { settings, updateSettings, offeredColumns, customColumns, columns };
}
