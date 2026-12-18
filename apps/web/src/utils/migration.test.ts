import { describe, expect, it, vi } from 'vitest';

import {
  MAX_MIGRATION_UPLOAD_BYTES,
  MAX_MIGRATION_UPLOAD_FILES,
  MIGRATION_SOURCE,
  MIGRATION_STATUS,
} from '@openathlete/shared';

import {
  checkMigrationFiles,
  isMigrationRunning,
  migrationFilesProblemLabel,
  migrationPhase,
  migrationTakesApiKey,
  migrationUnreadableLabel,
  migrationWarningLabel,
} from './migration';

vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      // Each message as its key and its parameters: "key{a:1}"
      get: (_, key: string) => (params?: Record<string, unknown>) =>
        params ? `${key}${JSON.stringify(params)}` : key,
    },
  ),
}));

const file = (name: string, size = 1000) => ({ name, size });

describe('migrationPhase', () => {
  it.each([
    [MIGRATION_STATUS.PENDING, 'analyzing'],
    [MIGRATION_STATUS.ANALYZING, 'analyzing'],
    [MIGRATION_STATUS.READY, 'preview'],
    [MIGRATION_STATUS.IMPORTING, 'importing'],
    [MIGRATION_STATUS.DONE, 'done'],
    [MIGRATION_STATUS.NEEDS_REVIEW, 'review'],
    [MIGRATION_STATUS.FAILED, 'failed'],
    [MIGRATION_STATUS.UNDONE, 'undone'],
  ])('shows %s as %s', (status, phase) => {
    expect(migrationPhase(status)).toBe(phase);
  });

  it('polls only while the server works on the import', () => {
    const running = Object.values(MIGRATION_STATUS).filter(isMigrationRunning);
    expect(running.sort()).toEqual(
      [
        MIGRATION_STATUS.ANALYZING,
        MIGRATION_STATUS.IMPORTING,
        MIGRATION_STATUS.PENDING,
      ].sort(),
    );
  });
});

describe('migrationTakesApiKey', () => {
  it('asks intervals.icu for a key and the others for files', () => {
    expect(migrationTakesApiKey(MIGRATION_SOURCE.INTERVALS_ICU)).toBe(true);
    expect(migrationTakesApiKey(MIGRATION_SOURCE.TRAININGPEAKS)).toBe(false);
    expect(migrationTakesApiKey(MIGRATION_SOURCE.FILES)).toBe(false);
  });
});

describe('checkMigrationFiles', () => {
  it('accepts zips, workout and activity files, whatever the case of the extension', () => {
    expect(
      checkMigrationFiles([
        file('export-2025.zip'),
        file('Threshold.ZWO'),
        file('ride.fit'),
        file('morning-run.GPX'),
        file('swim.tcx'),
        file('12345.fit.gz'),
        file('ramp.erg'),
        file('ramp.mrc'),
        file('metrics.csv'),
      ]),
    ).toBeNull();
  });

  it('asks for a file when there is none', () => {
    expect(checkMigrationFiles([])).toEqual({ kind: 'none' });
  });

  it('refuses more files than the API takes', () => {
    const files = Array.from(
      { length: MAX_MIGRATION_UPLOAD_FILES + 1 },
      (_, i) => file(`${i}.zwo`),
    );
    expect(checkMigrationFiles(files)).toEqual({
      kind: 'too_many',
      max: MAX_MIGRATION_UPLOAD_FILES,
    });
    expect(checkMigrationFiles(files.slice(1))).toBeNull();
  });

  it('refuses an upload heavier than the limit, all files together', () => {
    const half = MAX_MIGRATION_UPLOAD_BYTES / 2;
    expect(
      checkMigrationFiles([file('a.zip', half), file('b.zip', half)]),
    ).toBeNull();
    expect(
      checkMigrationFiles([file('a.zip', half), file('b.zip', half + 1)]),
    ).toEqual({ kind: 'too_large', maxMb: 512 });
  });

  it('names the first file it does not read', () => {
    expect(
      checkMigrationFiles([file('a.zip'), file('notes.pdf'), file('b.rar')]),
    ).toEqual({ kind: 'unsupported', name: 'notes.pdf' });
  });

  it('says what is wrong in words', () => {
    expect(migrationFilesProblemLabel({ kind: 'too_many', max: 20 })).toBe(
      'migration_files_too_many{"max":20}',
    );
    expect(
      migrationFilesProblemLabel({ kind: 'unsupported', name: 'x.pdf' }),
    ).toBe('migration_files_unsupported{"name":"x.pdf"}');
  });
});

describe('migrationWarningLabel', () => {
  it.each([
    'ramp_as_range',
    'zone_as_text',
    'nested_repeat_flattened',
    'unknown_element',
    'activity_file_skipped',
    'activity_without_file',
    'row_skipped',
    'unknown_sport',
    'unknown_metric',
  ])('explains %s', (code) => {
    expect(migrationWarningLabel(code)).toBe(`migration_warning_${code}`);
  });

  it('still says something of a code the app does not know yet', () => {
    expect(migrationWarningLabel('threshold_pace_as_text')).toBe(
      'migration_warning_other',
    );
  });
});

describe('migrationUnreadableLabel', () => {
  it.each([
    ['unsupported_type', 'migration_unreadable_unsupported_type'],
    ['not_this_format', 'migration_unreadable_not_this_format'],
    ['malformed', 'migration_unreadable_malformed'],
    ['parse_error', 'migration_unreadable_malformed'],
    ['empty', 'migration_unreadable_empty'],
    ['unknown_csv', 'migration_unreadable_unknown_csv'],
    ['not_an_activity', 'migration_unreadable_not_an_activity'],
    ['something_new', 'migration_unreadable_other'],
  ])('explains %s', (reason, label) => {
    expect(migrationUnreadableLabel(reason)).toBe(label);
  });
});
