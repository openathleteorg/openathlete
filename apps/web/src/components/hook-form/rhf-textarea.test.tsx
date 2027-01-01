// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useForm } from 'react-hook-form';
import { expect, it } from 'vitest';

import { FormProvider } from './form-provider';
import { RHFTextarea } from './rhf-textarea';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Form() {
  const methods = useForm({ defaultValues: { prompt: '' } });
  return (
    <FormProvider methods={methods}>
      <p id="hint">Describe your workout</p>
      <RHFTextarea name="prompt" aria-describedby="hint" />
      <button
        type="button"
        onClick={() => methods.setError('prompt', { message: 'Too long' })}
      >
        Set error
      </button>
      <button type="button" onClick={() => methods.clearErrors('prompt')}>
        Clear error
      </button>
    </FormProvider>
  );
}

it('links the error to the textarea and keeps the existing hint when cleared', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Form />));
    const field = container.querySelector('textarea')!;
    const [show, clear] = container.querySelectorAll('button');
    await act(async () => show.click());
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('Too long');
    expect(alert?.id).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe(`hint ${alert?.id}`);

    await act(async () => clear.click());
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(field.getAttribute('aria-invalid')).toBe('false');
    expect(field.getAttribute('aria-describedby')).toBe('hint');
  } finally {
    act(() => root.unmount());
  }
});
