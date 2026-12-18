import { describe, expect, it } from 'vitest';

import { MIGRATION_SOURCE } from '@openathlete/shared';

import { migrationPath, migrationSourceFor } from './coach-tool';

describe('migrationSourceFor', () => {
  it('opens the import on the tool, or files for those without a guide', () => {
    expect(migrationSourceFor('TRAININGPEAKS')).toBe(
      MIGRATION_SOURCE.TRAININGPEAKS,
    );
    expect(migrationSourceFor('FINAL_SURGE')).toBe(MIGRATION_SOURCE.FILES);
    expect(migrationSourceFor(null)).toBeNull();
  });

  it('leaves the choice to the page when the tool is unknown', () => {
    expect(migrationPath('NOLIO', 'coach_dashboard')).toBe(
      '/dashboard/migration?from=coach_dashboard&source=FILES',
    );
    expect(migrationPath(null, 'onboarding')).toBe(
      '/dashboard/migration?from=onboarding',
    );
  });
});
