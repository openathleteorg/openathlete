'use client';

import { animate, useInView, useReducedMotion } from 'framer-motion';
import { useEffect, useRef } from 'react';

/**
 * A figure that counts up to its value when it comes into view. The final
 * text is in the HTML from the server: without scripts, or with reduced
 * motion, the figure is simply there.
 */
export function CountUp({
  value,
  locale,
  className,
}: {
  value: number;
  /** BCP 47, for the thousands separator */
  locale: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '0px 0px -10% 0px' });
  const reduce = useReducedMotion();
  const format = new Intl.NumberFormat(locale);

  useEffect(() => {
    const element = ref.current;
    if (!element || !inView || reduce) return;
    const formatter = new Intl.NumberFormat(locale);
    const controls = animate(0, value, {
      duration: 1.6,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        element.textContent = formatter.format(Math.round(latest));
      },
    });
    return () => controls.stop();
  }, [inView, reduce, value, locale]);

  return (
    <span ref={ref} className={className}>
      {format.format(value)}
    </span>
  );
}
