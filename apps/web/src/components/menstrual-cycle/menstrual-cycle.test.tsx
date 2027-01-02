// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MENSTRUAL_FLOW, MENSTRUAL_SYMPTOM } from '@openathlete/shared';

import { MenstrualDayDialog } from './menstrual-day-dialog';
import { MenstrualDayRow } from './menstrual-day-row';
import { MenstrualSettingsCard } from './menstrual-settings-card';
import { useMenstrualCalendar } from './use-menstrual-calendar';

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  getCycle: vi.fn(),
  createPeriod: vi.fn(),
  updatePeriod: vi.fn(),
  deletePeriod: vi.fn(),
  saveDayLog: vi.fn(),
  deleteDayLog: vi.fn(),
  getShares: vi.fn(),
  unshare: vi.fn(),
  deleteAll: vi.fn(),
}));
vi.mock('@/api/menstrual-cycle/menstrual-cycle.api', () => ({
  MenstrualCycleAPI: api,
}));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = new Date(2026, 11, 20);
const coach = { coachUserId: 7, firstName: 'Ada', lastName: 'Coach' };
const settings = (enabled: boolean, hasData = false) => ({
  enabled,
  hormonalContraception: null,
  hasData,
});
const cycle = (over: object = {}) => ({
  periods: [],
  dayLogs: [],
  summary: { averageLength: null, regularity: 'UNKNOWN' },
  ...over,
});

let element: HTMLDivElement;
let root: Root;

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
const render = async (node: React.ReactNode) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  act(() =>
    root.render(
      <QueryClientProvider client={client}>{node}</QueryClientProvider>,
    ),
  );
  await settle();
};
// Dialogs are outside the element: the whole document is searched
const buttons = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].filter(
    (node) => node.textContent === text,
  );
const click = async (node: HTMLElement | undefined | null) => {
  expect(node).toBeTruthy();
  act(() => node!.click());
  await settle();
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  api.getShares.mockResolvedValue([]);
  api.getCycle.mockResolvedValue(cycle());
  element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
});
afterEach(() => {
  act(() => root.unmount());
  element.remove();
  vi.unstubAllGlobals();
});

describe('settings card', () => {
  const toggle = () =>
    document.querySelector<HTMLButtonElement>('#menstrual-enabled');

  it('turns on at once when nobody would see it', async () => {
    api.getSettings.mockResolvedValue(settings(false));
    api.updateSettings.mockResolvedValue(settings(true));
    await render(<MenstrualSettingsCard />);
    await click(toggle());
    expect(api.updateSettings.mock.calls[0][0]).toEqual({ enabled: true });
    expect(buttons('menstrual_log')).toHaveLength(1);
  });

  it('names the coaches who get access back before turning on', async () => {
    api.getSettings.mockResolvedValue(settings(false, true));
    api.updateSettings.mockResolvedValue(settings(true, true));
    api.getShares.mockResolvedValue([coach]);
    api.unshare.mockResolvedValue([]);
    await render(<MenstrualSettingsCard />);
    await click(toggle());

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Ada Coach');
    expect(api.updateSettings).not.toHaveBeenCalled();

    await click(buttons('menstrual_unshare', dialog)[0]);
    expect(api.unshare.mock.calls[0][0]).toBe(7);
    expect(dialog.textContent).not.toContain('Ada Coach');
    expect(api.updateSettings).not.toHaveBeenCalled();

    await click(buttons('menstrual_enable_confirm', dialog)[0]);
    expect(api.updateSettings.mock.calls[0][0]).toEqual({ enabled: true });
  });

  it('stays off when it cannot tell who would see it', async () => {
    api.getSettings.mockResolvedValue(settings(false));
    await render(<MenstrualSettingsCard />);
    api.getShares.mockRejectedValue(new Error('offline'));
    await click(toggle());
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('offers the deletion while it is off, after a confirmation', async () => {
    api.getSettings.mockResolvedValue(settings(false, true));
    await render(<MenstrualSettingsCard />);
    await click(buttons('menstrual_delete', element)[0]);
    expect(api.deleteAll).not.toHaveBeenCalled();
    await click(buttons('delete_')[0]);
    expect(api.deleteAll).toHaveBeenCalledTimes(1);
  });
});

describe('day dialog', () => {
  const symptom = (name: string) =>
    document.querySelector<HTMLElement>(
      `[aria-labelledby="menstrual-symptom-${name}"]`,
    )!;

  beforeEach(() => api.getSettings.mockResolvedValue(settings(true)));

  it('records what was chosen, and keeps "none" apart from no answer', async () => {
    const onClose = vi.fn();
    await render(<MenstrualDayDialog date={DAY} onClose={onClose} />);
    await click(buttons('menstrual_flow_none')[0]);
    await click(
      buttons(
        'menstrual_severity_absent',
        symptom(MENSTRUAL_SYMPTOM.CRAMPS),
      )[0],
    );
    await click(buttons('save')[0]);
    expect(api.saveDayLog.mock.calls[0][0]).toEqual({
      date: '2026-12-20',
      flow: MENSTRUAL_FLOW.NONE,
      symptoms: [{ symptom: MENSTRUAL_SYMPTOM.CRAMPS, severity: 0 }],
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on save without a note: bleeding and symptoms are optional', async () => {
    const onClose = vi.fn();
    await render(<MenstrualDayDialog date={DAY} onClose={onClose} />);
    await click(buttons('menstrual_period_start')[0]);
    expect(api.createPeriod).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    await click(buttons('save')[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.saveDayLog).not.toHaveBeenCalled();
    expect(api.deleteDayLog).not.toHaveBeenCalled();
  });

  it('deletes the entry once everything is taken back', async () => {
    api.getCycle.mockResolvedValue(
      cycle({
        dayLogs: [
          {
            menstrualDayLogId: 3,
            date: '2026-12-20',
            flow: MENSTRUAL_FLOW.LIGHT,
            symptoms: [],
          },
        ],
      }),
    );
    await render(<MenstrualDayDialog date={DAY} onClose={() => {}} />);
    await click(buttons('menstrual_flow_light')[0]);
    await click(buttons('save')[0]);
    expect(api.deleteDayLog.mock.calls[0][0]).toBe(3);
    expect(api.saveDayLog).not.toHaveBeenCalled();
  });

  it('starts a period on the day, and says when another covers it', async () => {
    const overlap = Object.assign(new Error(), {
      isAxiosError: true,
      response: { status: 409 },
    });
    api.createPeriod.mockRejectedValue(overlap);
    await render(<MenstrualDayDialog date={DAY} onClose={() => {}} />);
    await click(buttons('menstrual_period_start')[0]);
    expect(api.createPeriod.mock.calls[0][0]).toEqual({
      startDate: '2026-12-20',
    });
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(
      'menstrual_period_overlap',
    );
  });

  it('ends the running period on the day', async () => {
    api.getCycle.mockResolvedValue(
      cycle({
        periods: [
          { menstrualPeriodId: 5, startDate: '2026-12-17', endDate: null },
        ],
      }),
    );
    await render(<MenstrualDayDialog date={DAY} onClose={() => {}} />);
    await click(buttons('menstrual_period_end')[0]);
    expect(api.updatePeriod.mock.calls[0][0]).toEqual({
      menstrualPeriodId: 5,
      endDate: '2026-12-20',
    });
  });

  it('is kept out of analytics', async () => {
    await render(<MenstrualDayDialog date={DAY} onClose={() => {}} />);
    const dialog = document.querySelector('[data-menstrual-dialog]')!;
    expect(dialog.classList.contains('ph-no-capture')).toBe(true);
    expect(dialog.hasAttribute('data-cs-mask')).toBe(true);
  });
});

describe('calendar', () => {
  function Probe({ own }: { own: boolean }) {
    const { byDate } = useMenstrualCalendar(own, DAY, DAY);
    return <output>{byDate['2026-12-20']?.cycleDay ?? 'nothing'}</output>;
  }
  beforeEach(() =>
    api.getCycle.mockResolvedValue(
      cycle({
        periods: [
          {
            menstrualPeriodId: 5,
            startDate: '2026-12-17',
            endDate: '2026-12-19',
          },
        ],
      }),
    ),
  );

  it("asks nothing on someone else's calendar", async () => {
    await render(<Probe own={false} />);
    expect(element.textContent).toBe('nothing');
    expect(api.getSettings).not.toHaveBeenCalled();
    expect(api.getCycle).not.toHaveBeenCalled();
  });

  it('asks for no data while the tracking is off', async () => {
    api.getSettings.mockResolvedValue(settings(false, true));
    await render(<Probe own />);
    expect(element.textContent).toBe('nothing');
    expect(api.getCycle).not.toHaveBeenCalled();
  });

  it('keeps the height of a day without a cycle day when asked to', async () => {
    const row = () => element.querySelector('[data-menstrual-row]');
    await render(
      <MenstrualDayRow day={undefined} reserved onOpen={() => {}} />,
    );
    expect(row()).not.toBeNull();
    await render(
      <MenstrualDayRow day={undefined} reserved={false} onOpen={() => {}} />,
    );
    expect(row()).toBeNull();
  });
});
