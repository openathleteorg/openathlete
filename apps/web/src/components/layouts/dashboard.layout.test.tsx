// @vitest-environment jsdom
import { rememberClubJoinToken } from '@/utils/club-join';
import {
  readPendingCoachJoinToken,
  rememberCoachJoinToken,
} from '@/utils/coach-join';
import { CoachJoinView } from '@/views/join/coach-join-view';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DashboardLayout } from './dashboard.layout';

const accept = vi.hoisted(() => vi.fn());

vi.mock('@/api/coach-join-link', () => ({
  useCoachJoinLinkInfoQuery: () => ({ data: { coachName: 'Ana A.' } }),
  useAcceptCoachJoinLinkMutation: () => ({ mutate: accept }),
}));
vi.mock('@/contexts/auth', () => ({
  useAuthContext: () => ({ authenticated: true, loading: false }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = 'q3Jm0bP2xS9vYd8kLw4aZg';
let unmount: () => void;

function Where() {
  return <output>{useLocation().pathname}</output>;
}

async function openDashboard() {
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/dashboard/onboarding']}>
        <Where />
        <Routes>
          <Route
            path="/dashboard/onboarding"
            element={<DashboardLayout>dashboard</DashboardLayout>}
          />
          <Route path="/join/:token" element={<CoachJoinView />} />
          <Route path="/club-join/:token" element={null} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  unmount = () => act(() => root.unmount());
  return container;
}

describe('a join link opened before signing in', () => {
  beforeEach(() => {
    localStorage.clear();
    accept.mockClear();
  });
  afterEach(() => unmount());

  it('asks the signed-in account, naming the coach, and links only on a tap', async () => {
    rememberCoachJoinToken(TOKEN);
    const container = await openDashboard();

    expect(container.querySelector('output')?.textContent).toBe(
      `/join/${TOKEN}`,
    );
    expect(container.textContent).toContain('Ana A.');
    expect(accept).not.toHaveBeenCalled();
    // Asked once: leaving the page is a no
    expect(readPendingCoachJoinToken()).toBeNull();

    await act(async () => container.querySelector('button')?.click());
    expect(accept).toHaveBeenCalledWith(TOKEN, expect.anything());
  });

  it('does the same for a club', async () => {
    rememberClubJoinToken(TOKEN);
    const container = await openDashboard();
    expect(container.querySelector('output')?.textContent).toBe(
      `/club-join/${TOKEN}`,
    );
  });
});
