import { eventTemplateFolderKeys } from '@/api/event-template-folder/event-template-folder.keys';
import { eventTemplateKeys } from '@/api/event-template/event-template.keys';
import { eventKeys } from '@/api/event/event.keys';
import { metricKeys } from '@/api/metric/metric.keys';
import { trainingLoadKeys } from '@/api/training-load/training-load.keys';
import {
  MIGRATION_POLL_MS,
  isMigrationRunning,
  migrationPhase,
} from '@/utils/migration';
import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { MIGRATION_STATUS, MigrationImportDto } from '@openathlete/shared';

import { CreateMigrationImportInput, MigrationAPI } from './migration.api';
import { migrationKeys } from './migration.keys';

/** What an import creates or removes: calendar, library, metrics, load */
const IMPORTED_DATA = [
  eventKeys.root,
  eventTemplateKeys.root,
  eventTemplateFolderKeys.root,
  metricKeys.root,
  trainingLoadKeys.root,
];

const refreshImportedData = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: ({ queryKey: [first] }) =>
      typeof first === 'string' &&
      IMPORTED_DATA.some((root) => first.startsWith(root)),
  });

export const useMigrationImportsQuery = () =>
  useQuery({
    queryKey: migrationKeys.list,
    queryFn: MigrationAPI.list,
    refetchInterval: (query) =>
      query.state.data?.some((item) => isMigrationRunning(item.status))
        ? MIGRATION_POLL_MS
        : false,
  });

/**
 * One import, read again while the server works on it. `undoing` keeps the
 * reads going after an undo was asked: the import stays DONE until the
 * background job has removed everything.
 */
export function useMigrationImportQuery(
  migrationImportId: number | undefined,
  { undoing = false }: { undoing?: boolean } = {},
) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: migrationKeys.detail(migrationImportId ?? 0),
    queryFn: () => MigrationAPI.get(migrationImportId!),
    enabled: migrationImportId !== undefined,
    refetchInterval: (current) => {
      const status = current.state.data?.status;
      if (!status) return false;
      return isMigrationRunning(status) ||
        (undoing && status === MIGRATION_STATUS.DONE)
        ? MIGRATION_POLL_MS
        : false;
    },
  });

  // The calendar and library change when an import ends or is undone
  const status = query.data?.status;
  const previous = useRef(status);
  useEffect(() => {
    const before = previous.current;
    previous.current = status;
    if (!before || !status || before === status) return;
    const phase = migrationPhase(status);
    if (phase === 'done' || phase === 'undone') {
      void refreshImportedData(queryClient);
      void queryClient.invalidateQueries({ queryKey: migrationKeys.list });
    }
  }, [status, queryClient]);

  return query;
}

const storeImport = (queryClient: QueryClient, item: MigrationImportDto) => {
  queryClient.setQueryData(migrationKeys.detail(item.migrationImportId), item);
  return queryClient.invalidateQueries({ queryKey: migrationKeys.list });
};

export function useCreateMigrationImportMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      input,
      onProgress,
    }: {
      input: CreateMigrationImportInput;
      onProgress?: (share: number) => void;
    }) => MigrationAPI.create(input, onProgress),
    onSuccess: (item) => storeImport(queryClient, item),
  });
}

export function useConfirmMigrationImportMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (migrationImportId: number) =>
      MigrationAPI.confirm(migrationImportId),
    onSuccess: (item) => storeImport(queryClient, item),
  });
}

export function useUndoMigrationImportMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (migrationImportId: number) =>
      MigrationAPI.undo(migrationImportId),
    onSuccess: (item) => storeImport(queryClient, item),
  });
}

export const useRequestMigrationHelpMutation = () =>
  useMutation({ mutationFn: MigrationAPI.requestHelp });
