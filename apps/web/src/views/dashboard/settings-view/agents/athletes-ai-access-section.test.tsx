// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AthleteAiAccessDto } from '@openathlete/shared';

import { AthletesAiAccessSection } from './athletes-ai-access-section';

const api = vi.hoisted(() => ({
  athletes: undefined as unknown,
  connections: [] as unknown,
  mutate: vi.fn(),
}));

vi.mock('@/api/coach', () => ({
  useAthletesAiAccessQuery: () => ({ data: api.athletes }),
  useRequestAiAccessMutation: () => ({ mutate: api.mutate, isPending: false }),
}));
vi.mock('@/api/mcp', () => ({
  useMcpConnectionsQuery: () => ({ data: api.connections }),
}));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));
vi.mock('@/paraglide/messages', () => ({
  m: {
    coach_ai_requests_title: () => 'Permission',
    coach_ai_requests_description: () => 'Who has not allowed it',
    coach_ai_requests_notice: () => 'Already connected',
    coach_ai_requests_all_allowed: () => 'All allowed',
    coach_ai_requests_ask: () => 'Ask',
    coach_ai_requests_ask_label: ({ name }: { name: string }) => `Ask ${name}`,
    coach_ai_requests_asked_on: ({ date }: { date: string }) =>
      `Asked on ${date}`,
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const DAY_MS = 24 * 3_600_000;
const athlete = (
  athleteId: number,
  firstName: string,
  more: Partial<AthleteAiAccessDto> = {},
): AthleteAiAccessDto => ({
  athleteId,
  firstName,
  lastName: 'Lee',
  allowed: false,
  askedAt: null,
  ...more,
});
const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

describe('AthletesAiAccessSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    api.connections = [];
    api.mutate.mockReset();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (athletes: AthleteAiAccessDto[] | undefined) => {
    api.athletes = athletes;
    act(() => root.render(<AthletesAiAccessSection />));
  };
  const button = (name: string) =>
    container.querySelector<HTMLButtonElement>(`[aria-label="Ask ${name}"]`);
  const notice = () => container.querySelector('[data-ai-access-notice]');

  it('lists only the athletes who have not allowed it, and asks one', () => {
    render([athlete(1, 'Ann'), athlete(2, 'Bob', { allowed: true })]);

    expect(container.textContent).not.toContain('Bob');
    act(() => button('Ann Lee')!.click());
    expect(api.mutate.mock.calls[0][0]).toBe(1);
  });

  it('shows when it last asked, and the button again after three days', () => {
    render([
      athlete(1, 'Ann', { askedAt: daysAgo(1) }),
      athlete(2, 'Bob', { askedAt: daysAgo(4) }),
    ]);

    expect(container.textContent?.match(/Asked on/g)).toHaveLength(2);
    expect(button('Ann Lee')).toBeNull();
    expect(button('Bob Lee')).not.toBeNull();
  });

  it('warns a coach whose connected agent reads data', () => {
    const connection = { scopes: ['read'], expiresAt: null };
    api.connections = [connection];
    render([athlete(1, 'Ann')]);
    expect(notice()).not.toBeNull();

    api.connections = [
      { scopes: ['import'], expiresAt: null },
      { ...connection, expiresAt: daysAgo(1) },
    ];
    render([athlete(1, 'Ann')]);
    expect(notice()).toBeNull();

    api.connections = [connection];
    render([athlete(1, 'Ann', { allowed: true })]);
    expect(notice()).toBeNull();
    expect(container.textContent).toContain('All allowed');
    expect(container.textContent).not.toContain('Who has not');
  });

  it('stays hidden without an athlete', () => {
    render([]);
    expect(container.textContent).toBe('');
    render(undefined);
    expect(container.textContent).toBe('');
  });
});
