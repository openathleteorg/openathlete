// @vitest-environment jsdom
import { act, useCallback, useState } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  TrainingPlanApplyJobStatus,
  TrainingPlanApplyPreview,
  TrainingPlanTemplateSummary,
} from '@openathlete/shared';

import { ApplyPlanDialog } from './apply-plan-dialog';

const plan = {
  trainingPlanTemplateId: 5,
  name: 'VO2max',
  weeks: 8,
  sessions: 32,
} as TrainingPlanTemplateSummary;

const preview: TrainingPlanApplyPreview = {
  athleteId: 70,
  athleteName: 'Ada Lovelace',
  startDate: '2026-12-01',
  endDate: '2027-01-25',
  sessions: 30,
  skipped: 2,
  conflicts: [{ eventId: 1, name: 'Easy run', date: '2026-12-02' }],
  races: [],
  periods: [],
  overlappingPlans: [],
};

const ada = { athleteId: 70, userId: 7, name: 'Ada Lovelace' };
const alan = { athleteId: 71, userId: 8, name: 'Alan Turing' };
const athletes = vi.hoisted(() => ({ current: [] as unknown[] }));
const api = vi.hoisted(() => ({
  preview: vi.fn(),
  apply: vi.fn(),
  follow: vi.fn(),
}));
vi.mock('@/api/training-plan', () => ({
  // Holds the answer as the real mutation does, until it is reset
  usePreviewTrainingPlanMutation: () => {
    const [data, setData] = useState<unknown>();
    const reset = useCallback(() => setData(undefined), []);
    return {
      data,
      reset,
      isPending: false,
      mutateAsync: async (request: unknown) => setData(api.preview(request)),
    };
  },
  useApplyTrainingPlanMutation: () => ({
    isPending: false,
    mutateAsync: api.apply,
  }),
  useFollowTrainingPlanApplyJob: () => api.follow,
}));
vi.mock('./use-plan-athletes', () => ({
  usePlanAthletes: () => athletes.current,
}));
vi.mock('@/components/clubs/athlete-picker', () => ({
  AthletePicker: ({
    athletes: shown,
    selected,
    onChange,
  }: {
    athletes: { athleteId: number }[];
    selected: Set<number>;
    onChange: (selected: Set<number>) => void;
  }) =>
    shown.map(({ athleteId }) => (
      <button
        key={athleteId}
        type="button"
        data-pick={athleteId}
        onClick={() => onChange(new Set([...selected, athleteId]))}
      />
    )),
}));
// Plain fields in place of the pickers: the form is what is tested
vi.mock('@/components/hook-form', async () => {
  const { useFormContext } = await import('react-hook-form');
  return {
    FormProvider: (
      await vi.importActual<typeof import('@/components/hook-form')>(
        '@/components/hook-form',
      )
    ).FormProvider,
    RHFDatePicker: ({ name }: { name: string }) => (
      <input data-field={name} {...useFormContext().register(name)} />
    ),
  };
});
vi.mock('@/components/hook-form/rhf-select', async () => {
  const { useFormContext } = await import('react-hook-form');
  return {
    RHFSelect: ({
      name,
      children,
    }: {
      name: string;
      children: React.ReactNode;
    }) => (
      <select data-field={name} {...useFormContext().register(name)}>
        {children}
      </select>
    ),
  };
});
vi.mock('@/components/ui/select', () => ({
  SelectItem: ({
    value,
    children,
  }: {
    value: string;
    children: React.ReactNode;
  }) => <option value={value}>{children}</option>,
}));
const missingTargets = vi.hoisted(() => vi.fn(() => false));
vi.mock('@/components/missing-targets/toast-missing-targets', () => ({
  toastMissingTargets: missingTargets,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));
// Every message renders as its key, followed by its parameters.
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) => (params?: Record<string, unknown>) =>
        [String(key), ...Object.values(params ?? {})].join(' '),
    },
  ),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('ApplyPlanDialog', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onClose = vi.fn();

  beforeEach(() => {
    athletes.current = [ada];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    api.preview.mockReset().mockReturnValue([preview]);
    api.follow.mockReset();
    api.apply.mockReset().mockResolvedValue({
      status: 'done',
      results: [
        { athleteId: 70, trainingPlanId: 9, sessions: 30, replaced: 0 },
      ],
    });
    onClose.mockReset();
    toast.success.mockReset();
    toast.error.mockReset();
    render(plan);
  });

  const render = (shown: TrainingPlanTemplateSummary | null) =>
    act(() => root.render(<ApplyPlanDialog plan={shown} onClose={onClose} />));

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  // The dialog renders in a portal, outside the container
  const field = (name: string) =>
    document.querySelector<HTMLInputElement | HTMLSelectElement>(
      `[data-field="${name}"]`,
    )!;
  const change = (name: string, value: string) => {
    const element = field(name);
    const prototype =
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    act(() => {
      Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(
        element,
        value,
      );
      element.dispatchEvent(
        new Event(element instanceof HTMLSelectElement ? 'change' : 'input', {
          bubbles: true,
        }),
      );
    });
  };
  const submit = () =>
    act(async () => {
      document
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
      await new Promise((resolve) => setTimeout(resolve));
    });
  const shownPreview = () => document.querySelector('[data-plan-preview]');
  const submitLabel = () =>
    document.querySelector('button[type="submit"]')?.textContent;

  const request = {
    templateId: 5,
    body: {
      targets: [{ athleteId: 70, date: '2026-12-01' }],
      anchor: 'START',
      conflictMode: 'KEEP',
    },
  };

  it('shows what applying would do before applying anything', async () => {
    change('date', '2026-12-01T12:00:00');
    expect(submitLabel()).toBe('training_plans_preview');

    await submit();

    expect(api.preview).toHaveBeenCalledWith(request);
    expect(api.apply).not.toHaveBeenCalled();
    const text = shownPreview()?.textContent;
    expect(text).toContain('training_plans_preview_sessions 30');
    expect(text).toContain('training_plans_preview_skipped 2');
    expect(text).toContain('training_plans_preview_conflicts 1');
    expect(submitLabel()).toBe('training_plans_apply');
  });

  it('applies the plan that was previewed, then closes', async () => {
    change('date', '2026-12-01T12:00:00');
    await submit();
    await submit();

    expect(api.apply).toHaveBeenCalledWith(request);
    expect(toast.success).toHaveBeenCalledWith(
      'training_plans_applied_success 30',
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('asks for a new preview once a value changes', async () => {
    change('date', '2026-12-01T12:00:00');
    await submit();

    change('anchor', 'END');

    expect(shownPreview()).toBeNull();
    expect(submitLabel()).toBe('training_plans_preview');
    await submit();
    expect(api.apply).not.toHaveBeenCalled();
    expect(api.preview).toHaveBeenLastCalledWith({
      ...request,
      body: { ...request.body, anchor: 'END' },
    });
  });

  it('names the targets the athlete has no threshold for', async () => {
    change('date', '2026-12-01T12:00:00');
    await submit();
    api.apply.mockRejectedValue(new Error('missing targets'));
    missingTargets.mockReturnValueOnce(true);
    await submit();

    expect(missingTargets).toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('needs a date', async () => {
    await submit();

    expect(api.preview).not.toHaveBeenCalled();
  });

  describe('for a coach', () => {
    const queued = { status: 'queued', jobId: 'job-1' };
    const result = (athleteId: number) => ({
      athleteId,
      trainingPlanId: athleteId,
      sessions: 30,
      replaced: 0,
    });
    let onProgress: (status: Partial<TrainingPlanApplyJobStatus>) => void;
    let end: (status: Partial<TrainingPlanApplyJobStatus> | null) => void;

    beforeEach(() => {
      athletes.current = [ada, alan];
      api.preview.mockReturnValue([
        preview,
        { ...preview, athleteId: 71, athleteName: 'Alan Turing', skipped: 0 },
      ]);
      api.apply.mockResolvedValue(queued);
      api.follow.mockImplementation((_jobId, progress) => {
        onProgress = progress;
        return new Promise((resolve) => {
          end = resolve;
        });
      });
      render(null);
      render(plan);
    });

    const pick = (athleteId: number) =>
      act(() =>
        document
          .querySelector<HTMLButtonElement>(`[data-pick="${athleteId}"]`)!
          .click(),
      );
    const applyToBoth = async () => {
      pick(70);
      pick(71);
      change('date', '2026-12-01T12:00:00');
      await submit();
      await submit();
    };
    const finish = (status: Partial<TrainingPlanApplyJobStatus> | null) =>
      act(async () => end(status));
    const oneRefused: Partial<TrainingPlanApplyJobStatus> = {
      state: 'completed',
      results: [result(70)],
      failures: [
        {
          athleteId: 71,
          error: 'lacks',
          missing: [{ kind: 'zone', name: 'Zone 4', zoneType: null }],
        },
      ],
    };

    it('picks nobody by itself', async () => {
      change('date', '2026-12-01T12:00:00');
      await submit();

      expect(api.preview).not.toHaveBeenCalled();
      expect(
        document.querySelector<HTMLButtonElement>('button[type="submit"]')!
          .disabled,
      ).toBe(true);
    });

    it('previews each athlete picked, then applies to all of them', async () => {
      pick(70);
      pick(71);
      change('date', '2026-12-01T12:00:00');
      await submit();

      const rows = document.querySelectorAll('[data-plan-preview-athlete]');
      expect(rows).toHaveLength(2);
      expect(rows[0].textContent).toContain('training_plans_preview_skipped 2');
      expect(rows[1].textContent).toContain('Alan Turing');
      expect(rows[1].textContent).not.toContain('skipped');

      await submit();
      expect(api.apply).toHaveBeenCalledWith({
        ...request,
        body: {
          ...request.body,
          targets: [
            { athleteId: 70, date: '2026-12-01' },
            { athleteId: 71, date: '2026-12-01' },
          ],
        },
      });
    });

    it('shows how far the job is, and closes once everyone has the plan', async () => {
      await applyToBoth();
      act(() => onProgress({ results: [result(70)], failures: [] }));
      expect(
        document.querySelector('[data-plan-progress]')?.textContent,
      ).toContain('training_plans_applying 1 2');
      expect(onClose).not.toHaveBeenCalled();

      await finish({
        state: 'completed',
        results: [result(70), result(71)],
        failures: [],
      });
      expect(toast.success).toHaveBeenCalledWith(
        'training_plans_applied_athletes 2',
      );
      expect(onClose).toHaveBeenCalled();
    });

    it('names who got no plan, and what they lack', async () => {
      await applyToBoth();
      await finish(oneRefused);

      const text = document.querySelector(
        '[data-plan-not-applied]',
      )?.textContent;
      expect(text).toContain('Alan Turing');
      expect(text).toContain('Zone 4');
      expect(text).not.toContain('Ada');
      expect(toast.success).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('counts who a failed job did not reach', async () => {
      await applyToBoth();
      await finish({ state: 'failed', results: [result(70)], failures: [] });

      expect(
        document.querySelector('[data-plan-not-applied]')?.textContent,
      ).toBe('training_plans_not_applied_athlete Alan Turing');
    });

    it('says it in a toast when the dialog was closed meanwhile', async () => {
      await applyToBoth();
      render(null);
      await finish(oneRefused);

      expect(toast.error).toHaveBeenCalledWith(
        'training_plans_not_applied_title 1 2',
        expect.anything(),
      );
      expect(onClose).not.toHaveBeenCalled();
    });

    it('does not call it a success when the end is unknown', async () => {
      await applyToBoth();
      await finish(null);

      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('training_plans_apply_unknown');
    });
  });
});
