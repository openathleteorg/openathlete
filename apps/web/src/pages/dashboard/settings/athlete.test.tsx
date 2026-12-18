// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AthleteSettingsPage } from './athlete';

vi.mock('@/components/session-validation-settings-card', () => ({
  SessionValidationSettingsCard: () => null,
}));
vi.mock('@/components/training-zone-editor/training-zone-editor', () => ({
  TrainingZoneEditor: () => null,
}));
vi.mock('@/hooks/use-athlete-info', () => ({
  useAthleteInfo: () => ({
    athlete: { user: { firstName: 'Ada', lastName: 'Lovelace' } },
    isCurrentUser: false,
  }),
}));
vi.mock('@/paraglide/messages', () => ({
  m: {
    settings: () => 'Settings',
    settings_of: ({ firstName, lastName }: Record<string, string>) =>
      `Settings of ${firstName} ${lastName}`,
  },
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it('titles the coach view of an athlete settings page with the athlete name', () => {
  act(() => {
    root.render(
      <MemoryRouter initialEntries={['/dashboard/settings/7']}>
        <Routes>
          <Route
            path="/dashboard/settings/:athleteId"
            element={<AthleteSettingsPage />}
          />
        </Routes>
      </MemoryRouter>,
    );
  });
  expect(document.head.querySelector('title')?.textContent).toBe(
    'Settings of Ada Lovelace',
  );
});
