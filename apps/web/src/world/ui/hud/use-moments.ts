import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

export interface Moment {
  id: number;
  icon: ReactNode;
  color: string;
  title: string;
  detail?: string;
}

/** How long a moment stays: long enough to read at 180 bpm */
const MOMENT_S = 5;
const MAX_SHOWN = 3;

/** A queue of short, never blocking news: a block done, a sensor back */
export function useMoments() {
  const [moments, setMoments] = useState<Moment[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  const show = useCallback((moment: Omit<Moment, 'id'>) => {
    const id = nextId.current++;
    setMoments((shown) => [...shown, { ...moment, id }].slice(-MAX_SHOWN));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setMoments((shown) => shown.filter((item) => item.id !== id));
    }, MOMENT_S * 1000);
    timers.current.add(timer);
  }, []);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  return { moments, show };
}
