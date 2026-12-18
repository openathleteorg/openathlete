'use client';

import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'framer-motion';
import { type ReactNode, useRef } from 'react';

/**
 * Lets its content slide a little slower than the page as it scrolls by:
 * the depth of a wide view. `range` is the travel, in percent of its height.
 */
export function Drift({
  children,
  className,
  range = 7,
}: {
  children: ReactNode;
  className?: string;
  range?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [`-${range}%`, `${range}%`]);
  return (
    <div ref={ref} className={className}>
      <motion.div className="size-full" style={reduce ? undefined : { y }}>
        {children}
      </motion.div>
    </div>
  );
}
