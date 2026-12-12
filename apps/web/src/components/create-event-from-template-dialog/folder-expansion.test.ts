import { describe, expect, it } from 'vitest';

import { EventTemplateFolder } from '@openathlete/shared';

import {
  areAllFoldersCollapsed,
  areAllFoldersExpanded,
  collapseAllFolders,
  expandAllFolders,
  setFolderExpanded,
} from './folder-expansion';

const folder = (id: number, parentFolderId: number | null = null) =>
  ({ eventTemplateFolderId: id, parentFolderId }) as EventTemplateFolder;

// A root folder with a subfolder, and another root folder
const folders = [folder(1), folder(2, 1), folder(3)];

describe('folder expansion', () => {
  it('opens every folder by default', () => {
    const collapsed = expandAllFolders();
    expect(areAllFoldersExpanded(collapsed, folders)).toBe(true);
    expect(areAllFoldersCollapsed(collapsed, folders)).toBe(false);
  });

  it('collapses every folder, subfolders included', () => {
    const collapsed = collapseAllFolders(folders);
    expect([...collapsed].sort()).toEqual([1, 2, 3]);
    expect(areAllFoldersCollapsed(collapsed, folders)).toBe(true);
    expect(areAllFoldersExpanded(collapsed, folders)).toBe(false);
  });

  it('opens one folder of a collapsed library, and closes it again', () => {
    const opened = setFolderExpanded(collapseAllFolders(folders), 1, true);
    expect(opened.has(1)).toBe(false);
    expect(opened.has(2)).toBe(true);
    expect(areAllFoldersCollapsed(opened, folders)).toBe(false);
    expect(areAllFoldersExpanded(opened, folders)).toBe(false);

    expect(setFolderExpanded(opened, 1, false).has(1)).toBe(true);
  });

  it('keeps the same set when nothing changes', () => {
    const collapsed = collapseAllFolders(folders);
    expect(setFolderExpanded(collapsed, 1, false)).toBe(collapsed);
    const expanded = expandAllFolders();
    expect(setFolderExpanded(expanded, 1, true)).toBe(expanded);
  });

  it('shows a folder created after a collapse open', () => {
    const collapsed = collapseAllFolders(folders);
    const withNew = [...folders, folder(4)];
    expect(collapsed.has(4)).toBe(false);
    expect(areAllFoldersCollapsed(collapsed, withNew)).toBe(false);
  });

  it('ignores folders deleted since', () => {
    const collapsed = setFolderExpanded(expandAllFolders(), 9, false);
    expect(areAllFoldersExpanded(collapsed, folders)).toBe(true);
  });

  it('counts an empty library as both, so neither action applies', () => {
    expect(areAllFoldersCollapsed(expandAllFolders(), [])).toBe(true);
    expect(areAllFoldersExpanded(expandAllFolders(), [])).toBe(true);
  });
});
