import { type KeyboardEvent, useRef } from 'react';

/**
 * Keyboard for a radio group, as the ARIA pattern has it: one tab stop on
 * the checked option, the arrow keys move the choice and the focus.
 */
export function useRadioKeys<T>(
  values: readonly T[],
  current: T,
  onSelect: (value: T) => void,
) {
  const items = useRef<(HTMLElement | null)[]>([]);
  const index = Math.max(0, values.indexOf(current));

  const onKeyDown = (event: KeyboardEvent) => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + values.length) % values.length;
    onSelect(values[next]);
    items.current[next]?.focus();
  };

  /** Spread on each option */
  const item = (i: number) => ({
    ref: (element: HTMLElement | null) => {
      items.current[i] = element;
    },
    role: 'radio' as const,
    'aria-checked': i === index,
    tabIndex: i === index ? 0 : -1,
  });

  return { onKeyDown, item };
}
