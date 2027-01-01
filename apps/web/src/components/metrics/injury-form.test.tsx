// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InjuryForm } from './injury-form';

vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('@/utils/label-map/core', () => ({
  injuryStatusLabelMap: new Proxy({}, { get: (_, key) => String(key) }),
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

describe('Injury form', () => {
  let element: HTMLDivElement;
  let root: Root;
  const onSubmit = vi.fn();

  const field = (name: string) =>
    element.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const type = async (name: string, value: string) => {
    // React only sees a change made through the native setter
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!;
    await act(async () => {
      setter.call(field(name), value);
      field(name).dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  // Straight to the form, past the browser's own check of required fields
  const submit = async () => {
    await act(async () => {
      element
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };

  beforeEach(async () => {
    onSubmit.mockReset();
    element = document.createElement('div');
    document.body.appendChild(element);
    root = createRoot(element);
    await act(async () => root.render(<InjuryForm onSubmit={onSubmit} />));
    await type('location', 'Knee');
  });
  afterEach(() => {
    act(() => root.unmount());
    element.remove();
  });

  it('starts without a pain score, and does not save without one', async () => {
    expect(field('painOutOf10').value).toBe('');
    await submit();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(element.querySelector('[role="alert"]')?.textContent).toBe(
      'required',
    );
  });

  it('refuses a score typed then cleared, rather than saving 0', async () => {
    await type('painOutOf10', '4');
    await type('painOutOf10', '');
    await submit();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('takes 0 when the athlete gives it', async () => {
    await type('painOutOf10', '0');
    await submit();
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ location: 'Knee', painOutOf10: 0 }),
    );
  });
});
