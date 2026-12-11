// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MIGRATION_SOURCE } from '@openathlete/shared';

import { MigrationGuide } from './migration-guide';

const mocks = vi.hoisted(() => ({ tool: null as string | null }));

vi.mock('@/api/user', () => ({
  useGetMeQuery: () => ({ data: { coachCurrentTool: mocks.tool } }),
}));
vi.mock('@/contexts/auth', () => ({ useUserRoles: () => ['COACH'] }));
vi.mock('@/components/import-ics-plan-dialog/import-ics-plan-dialog', () => ({
  ImportIcsPlanDialog: () => null,
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

const guide = () => {
  act(() =>
    root.render(
      <MigrationGuide choice={MIGRATION_SOURCE.FILES} withTeam={false} />,
    ),
  );
  return container.textContent ?? '';
};

describe('the workout files guide', () => {
  it('tells a Nolio coach how Nolio exports its sessions', () => {
    mocks.tool = 'NOLIO';
    expect(guide()).toContain('Nolio');
    expect(guide()).not.toContain('Final Surge:');
  });

  it('tells a Final Surge coach where its files are', () => {
    mocks.tool = 'FINAL_SURGE';
    expect(guide()).toContain('Workout Builder');
  });

  it('stays generic for anyone else', () => {
    mocks.tool = null;
    expect(guide()).not.toContain('From Nolio');
    expect(guide()).not.toContain('Workout Builder');
  });
});
