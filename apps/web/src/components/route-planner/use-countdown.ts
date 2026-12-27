import { useEffect, useState } from 'react';

const secondsTo = (end: number) =>
  Math.max(0, Math.ceil((end - Date.now()) / 1000));

/** Whole seconds left, 0 when it is over, and how to start it */
export function useCountdown() {
  const [end, setEnd] = useState(0);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    // By the clock: a tab in the background ticks late
    const timer = setInterval(() => {
      const seconds = secondsTo(end);
      setLeft(seconds);
      if (!seconds) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [end]);

  const start = (seconds: number) => {
    setEnd(Date.now() + seconds * 1000);
    setLeft(seconds);
  };
  return [left, start] as const;
}
