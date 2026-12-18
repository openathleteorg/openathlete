import { useState } from 'react';

import { CoachCurrentTool, MigrationHelpRequestDto } from '@openathlete/shared';

interface Draft {
  tool?: CoachCurrentTool;
  athleteCount: string;
  hasExport: boolean | null;
}

/**
 * The answers of the help form, and the request once they are complete.
 * `defaultTool` is the tool the coach named during the onboarding.
 */
export function useMigrationHelpDraft(defaultTool: CoachCurrentTool | null) {
  const [draft, setDraft] = useState<Draft>({
    athleteCount: '',
    hasExport: null,
  });
  const tool = draft.tool ?? defaultTool;
  const athleteCount = Number(draft.athleteCount);
  const request: MigrationHelpRequestDto | null =
    tool &&
    draft.hasExport !== null &&
    Number.isInteger(athleteCount) &&
    athleteCount >= 1 &&
    athleteCount <= 1000
      ? { tool, athleteCount, hasExport: draft.hasExport }
      : null;
  return {
    request,
    fields: {
      tool,
      athleteCount: draft.athleteCount,
      hasExport: draft.hasExport,
      onChange: (patch: Partial<Draft>) =>
        setDraft((current) => ({ ...current, ...patch })),
    },
  };
}

export type MigrationHelpDraftFields = ReturnType<
  typeof useMigrationHelpDraft
>['fields'];
