import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';

import { CoachCurrentTool, MIGRATION_SOURCE } from '@openathlete/shared';

// Brand names stay as they are in every language
export const TOOL_LABELS: Record<CoachCurrentTool, () => string> = {
  TRAININGPEAKS: () => 'TrainingPeaks',
  NOLIO: () => 'Nolio',
  FINAL_SURGE: () => 'Final Surge',
  INTERVALS_ICU: () => 'intervals.icu',
  SPREADSHEET: m.onboarding_tool_spreadsheet,
  OTHER: m.onboarding_tool_other,
};

/**
 * Where the import page opens for the coach's tool: a file export for the
 * tools it has no guide of, its own choice when we don't know the tool
 */
export function migrationSourceFor(
  tool: CoachCurrentTool | null,
): MIGRATION_SOURCE | 'OTHER' | null {
  switch (tool) {
    case 'TRAININGPEAKS':
      return MIGRATION_SOURCE.TRAININGPEAKS;
    case 'INTERVALS_ICU':
      return MIGRATION_SOURCE.INTERVALS_ICU;
    case 'NOLIO':
    case 'FINAL_SURGE':
    case 'SPREADSHEET':
      return MIGRATION_SOURCE.FILES;
    case 'OTHER':
      return 'OTHER';
    default:
      return null;
  }
}

/** The import page, opened on the coach's tool when we know it */
export function migrationPath(tool: CoachCurrentTool | null, from: string) {
  const source = migrationSourceFor(tool);
  const params = new URLSearchParams({ from, ...(source && { source }) });
  return `${getPath(['dashboard', 'migration'])}?${params}`;
}
