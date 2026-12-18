// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClubCapacityLine } from './club-capacity';

const mocks = vi.hoisted(() => ({
  channel: vi.fn<() => 'stripe' | 'app-store' | 'play-store' | null>(),
}));

vi.mock('@/utils/capacitor', () => ({ purchaseChannel: mocks.channel }));
vi.mock('@/utils/club-plan', () => ({ clubPlanPrice: () => '€150' }));
vi.mock('./club-plan', () => ({ ClubPlanBuy: () => null }));
vi.mock('./organisation-plan', () => ({ OrganisationOffer: () => null }));
vi.mock('@/paraglide/messages', () => ({
  m: {
    club_capacity_club: (v: { athletes: number; maxAthletes: number }) =>
      `Club plan · ${v.athletes}/${v.maxAthletes} athletes`,
    club_capacity_athletes: (v: { athletes: number; maxAthletes: number }) =>
      `${v.athletes}/${v.maxAthletes} athletes`,
    club_capacity: () => 'free',
  },
}));

let container: HTMLDivElement;
let root: Root;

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

const onPlan = {
  plan: 'club',
  athletes: 30,
  maxAthletes: 150,
  staff: 4,
  maxStaff: null,
} as unknown as Parameters<typeof ClubCapacityLine>[0]['capacity'];

describe('ClubCapacityLine', () => {
  it('names the Club plan on the web, which sells it', () => {
    mocks.channel.mockReturnValue('stripe');
    act(() => root.render(<ClubCapacityLine capacity={onPlan} />));
    expect(container.textContent).toBe('Club plan · 30/150 athletes');
  });

  it('gives only the count in the mobile apps, which sell no Club plan', () => {
    mocks.channel.mockReturnValue('play-store');
    act(() => root.render(<ClubCapacityLine capacity={onPlan} />));
    expect(container.textContent).toBe('30/150 athletes');
  });
});
