// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { McpCoachAccessDto } from '@openathlete/shared';

import { CoachAiAccessSection } from './coach-ai-access-section';

const api = vi.hoisted(() => ({
  coaches: undefined as unknown,
  mutate: vi.fn(),
}));

vi.mock('@/api/mcp', () => ({
  useCoachAiAccessQuery: () => ({ data: api.coaches }),
  useSetCoachAiAccessMutation: () => ({ mutate: api.mutate, isPending: false }),
}));
vi.mock('@/paraglide/messages', () => ({
  m: {
    mcp_coach_access_title: () => 'AI assistants',
    mcp_coach_access_description: () => 'Off until you allow it',
    mcp_coach_access_allowed: () => 'Allowed',
    mcp_coach_access_refused: () => 'Refused',
    mcp_coach_access_failed: () => 'Failed',
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const COACHES: McpCoachAccessDto[] = [
  { coachUserId: 7, firstName: 'Ann', lastName: 'Lee', grantedAt: null },
  {
    coachUserId: 8,
    firstName: 'Bob',
    lastName: 'Ray',
    grantedAt: new Date('2027-01-01'),
  },
];

describe('CoachAiAccessSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    api.mutate.mockReset();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (coaches: McpCoachAccessDto[] | undefined) => {
    api.coaches = coaches;
    act(() => root.render(<CoachAiAccessSection />));
  };
  const switchOf = (coachUserId: number) =>
    container.querySelector<HTMLButtonElement>(
      `#coach-ai-access-${coachUserId}`,
    )!;

  it('shows a switch for each coach, off for one not allowed', () => {
    render(COACHES);

    expect(switchOf(7).getAttribute('aria-checked')).toBe('false');
    expect(switchOf(8).getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('label[for="coach-ai-access-7"]')).toEqual(
      expect.objectContaining({ textContent: 'Ann Lee' }),
    );
  });

  it('allows and withdraws for that coach alone', () => {
    render(COACHES);
    act(() => switchOf(7).click());
    act(() => switchOf(8).click());

    expect(api.mutate.mock.calls.map(([change]) => change)).toEqual([
      { coachUserId: 7, allowed: true },
      { coachUserId: 8, allowed: false },
    ]);
  });

  it('stays hidden without a coach', () => {
    render([]);
    expect(container.textContent).toBe('');
    render(undefined);
    expect(container.textContent).toBe('');
  });
});
