// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AthleteInjury, INJURY_STATUS } from '@openathlete/shared';

import { InjuryLogsTable } from './injury-logs-table';

const api = vi.hoisted(() => ({
  getInjuries: vi.fn(),
  createInjury: vi.fn(),
  updateInjury: vi.fn(),
  deleteInjury: vi.fn(),
}));
vi.mock('@/api/injury/injury.api', () => ({ InjuryAPI: api }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('@/utils/label-map/core', () => ({
  injuryStatusLabelMap: new Proxy({}, { get: (_, key) => String(key) }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const entry = (
  athleteInjuryId: number,
  status: INJURY_STATUS,
  location: string,
): AthleteInjury =>
  ({
    athleteInjuryId,
    athleteId: 42,
    location,
    painScore: 0.4,
    context: 'Sore since the long run',
    status,
    sourceActivityId: null,
    createdAt: new Date('2026-12-10T10:00:00Z'),
    updatedAt: new Date('2026-12-10T10:00:00Z'),
  }) as AthleteInjury;

describe('Injury log table', () => {
  let element: HTMLDivElement;
  let root: Root;
  let cache: QueryClient;

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={cache}>
          <InjuryLogsTable />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  const byLabel = (label: string) =>
    element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

  beforeEach(() => {
    vi.resetAllMocks();
    api.getInjuries.mockResolvedValue([
      entry(1, INJURY_STATUS.STABLE, 'Achilles left'),
      entry(2, INJURY_STATUS.RESOLVED, 'Knee'),
    ]);
    api.updateInjury.mockResolvedValue({});
    api.deleteInjury.mockResolvedValue({ success: true });
    cache = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    element = document.createElement('div');
    document.body.appendChild(element);
    root = createRoot(element);
  });
  afterEach(() => {
    act(() => root.unmount());
    element.remove();
    cache.clear();
  });

  it('says the log is empty, leaving the add action to the page header', async () => {
    api.getInjuries.mockResolvedValue([]);
    await render();
    expect(element.textContent).toContain('no_injuries_found');
    // The page header carries the one add action: a second button in the
    // empty card read as a duplicate, so the table has none
    expect(
      [...element.querySelectorAll('button')].some(
        (candidate) => candidate.textContent === 'injury_add',
      ),
    ).toBe(false);
  });

  it('shows the status in its own column, so a status can progress', async () => {
    await render();
    // One trigger per row, named after the body part, holding the status
    const trigger = byLabel('status Achilles left');
    expect(trigger).toBeTruthy();
    expect(trigger?.textContent).toContain(INJURY_STATUS.STABLE);
    expect(byLabel('status Knee')).toBeTruthy();

    // In the Status column, not beside the trash: the state is data
    const headers = [...element.querySelectorAll('th')].map((th) =>
      th.textContent?.trim(),
    );
    const row = trigger?.closest('tr');
    const cells = [...(row?.querySelectorAll('td') ?? [])];
    expect(headers).toHaveLength(cells.length);
    const statusIndex = headers.findIndex((header) => header === 'status');
    expect(statusIndex).toBeGreaterThan(-1);
    expect(cells[statusIndex]?.contains(trigger!)).toBe(true);
    // And the last column is the actions one, with the trash button alone
    expect(headers[headers.length - 1]).toBe('actions');
    const trash = cells[cells.length - 1]?.querySelector(
      'button[aria-label^="injury_delete"]',
    );
    expect(trash).toBeTruthy();
    expect(cells[cells.length - 1]?.contains(trigger!)).toBe(false);
  });

  it('asks before deleting: the trash button alone deletes nothing', async () => {
    await render();
    const trash = byLabel('injury_delete Achilles left');
    expect(trash).toBeTruthy();
    await act(async () => trash!.click());
    // The click opens the confirmation; only confirming calls the API
    expect(api.deleteInjury).not.toHaveBeenCalled();
  });

  it('names the entry in each row action, so two rows are told apart', async () => {
    await render();
    expect(byLabel('injury_delete Achilles left')).toBeTruthy();
    expect(byLabel('injury_delete Knee')).toBeTruthy();
    expect(byLabel('restore_equipment Achilles left')).toBeNull();
  });
});
