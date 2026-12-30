import { hapticSelection } from '@/utils/haptics';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { Trash2 } from 'lucide-react';
import { type ReactNode, useRef } from 'react';

const REVEAL = 88;

interface P {
  children: ReactNode;
  /** Asked for, not done: the caller confirms */
  onDelete: () => void;
  deleteLabel: string;
}

/**
 * A row that slides left to show its deletion, as in a phone's own lists.
 * The button is a real one, reached by keyboard and screen readers too.
 */
export function SwipeRow({ children, onDelete, deleteLabel }: P) {
  const x = useMotionValue(0);
  // At rest its colour would show through the edges of the row
  const opacity = useTransform(x, (value) => (value < 0 ? 1 : 0));
  const dragged = useRef(false);
  const settle = (to: number) =>
    animate(x, to, { type: 'spring', stiffness: 500, damping: 42 });

  return (
    <div className="relative overflow-hidden">
      <motion.button
        type="button"
        aria-label={deleteLabel}
        className="absolute inset-y-0 right-0 flex items-center justify-center bg-destructive text-white"
        style={{ width: REVEAL, opacity }}
        onFocus={() => settle(-REVEAL)}
        onBlur={() => settle(0)}
        onClick={() => {
          settle(0);
          onDelete();
        }}
      >
        <Trash2 className="size-5" />
      </motion.button>
      <motion.div
        className="relative bg-background"
        style={{ x, touchAction: 'pan-y' }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -REVEAL, right: 0 }}
        dragElastic={0.08}
        dragMomentum={false}
        onDragStart={() => {
          dragged.current = true;
        }}
        onDragEnd={(_, info) => {
          const open = info.offset.x < -REVEAL / 2 || info.velocity.x < -400;
          if (open) hapticSelection();
          settle(open ? -REVEAL : 0);
        }}
        // The end of a swipe is not a tap on the row
        onClickCapture={(event) => {
          if (!dragged.current) return;
          dragged.current = false;
          event.stopPropagation();
          event.preventDefault();
        }}
        onPointerDownCapture={() => {
          dragged.current = false;
        }}
      >
        {children}
      </motion.div>
    </div>
  );
}
