import { Notice } from '../kit';
import type { Moment } from './use-moments';

export function MomentStack({ moments }: { moments: Moment[] }) {
  return (
    <div className="grid w-[22em] gap-[0.6em]" role="status" aria-live="polite">
      {moments.map((moment) => (
        <Notice
          key={moment.id}
          className="w-moment bg-[var(--w-panel)]"
          icon={moment.icon}
          color={moment.color}
          title={moment.title}
          detail={moment.detail}
        />
      ))}
    </div>
  );
}
