export const migrationKeys = {
  root: 'MigrationAPI',
  list: ['MigrationAPI', 'list'] as const,
  detail: (migrationImportId: number) =>
    ['MigrationAPI', 'detail', migrationImportId] as const,
} as const;
