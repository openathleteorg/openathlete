import { useCallback, useMemo, useState } from 'react';

import { EventTemplateFolder } from '@openathlete/shared';

/**
 * Which folders of a template library are open. The set holds the collapsed
 * ones, so a folder created or moved in later shows open, as folders always
 * have.
 */
export type CollapsedFolders = ReadonlySet<number>;

export const setFolderExpanded = (
  collapsed: CollapsedFolders,
  folderId: number,
  expanded: boolean,
): CollapsedFolders => {
  if (expanded !== collapsed.has(folderId)) return collapsed;
  const next = new Set(collapsed);
  if (expanded) next.delete(folderId);
  else next.add(folderId);
  return next;
};

export const collapseAllFolders = (
  folders: readonly EventTemplateFolder[],
): CollapsedFolders =>
  new Set(folders.map((folder) => folder.eventTemplateFolderId));

export const expandAllFolders = (): CollapsedFolders => new Set();

// Ids of deleted folders may linger in the set: only the current ones count
export const areAllFoldersCollapsed = (
  collapsed: CollapsedFolders,
  folders: readonly EventTemplateFolder[],
) => folders.every((folder) => collapsed.has(folder.eventTemplateFolderId));

export const areAllFoldersExpanded = (
  collapsed: CollapsedFolders,
  folders: readonly EventTemplateFolder[],
) => !folders.some((folder) => collapsed.has(folder.eventTemplateFolderId));

/** Lets a library open or close every folder at once */
export type FolderExpansion = {
  isExpanded: (folderId: number) => boolean;
  setExpanded: (folderId: number, expanded: boolean) => void;
};

export function useFolderExpansion(folders: readonly EventTemplateFolder[]) {
  const [collapsed, setCollapsed] =
    useState<CollapsedFolders>(expandAllFolders);

  const setExpanded = useCallback(
    (folderId: number, expanded: boolean) =>
      setCollapsed((current) => setFolderExpanded(current, folderId, expanded)),
    [],
  );

  return useMemo(
    () => ({
      expansion: {
        isExpanded: (folderId: number) => !collapsed.has(folderId),
        setExpanded,
      } satisfies FolderExpansion,
      collapseAll: () => setCollapsed(collapseAllFolders(folders)),
      expandAll: () => setCollapsed(expandAllFolders()),
      allCollapsed: areAllFoldersCollapsed(collapsed, folders),
      allExpanded: areAllFoldersExpanded(collapsed, folders),
    }),
    [collapsed, folders, setExpanded],
  );
}
