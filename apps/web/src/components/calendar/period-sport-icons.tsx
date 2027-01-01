import { cn } from '@/utils/shadcn';

import { Cycle, SPORT_TYPE } from '@openathlete/shared';

import { SportIcon } from '../sport-icon/sport-icon';
import { possibleSportsText } from './utils/cycle-kind';

/** The sports a period leaves possible, as icons; the tooltip names them all */
export function PeriodSportIcons({
  cycle,
  max = 3,
  onBar = false,
}: {
  cycle: Pick<Cycle, 'allowedSports'>;
  max?: number;
  /** On the hatched bar, whose stripes would swallow the thin lines */
  onBar?: boolean;
}) {
  const text = possibleSportsText(cycle);
  if (!text) return null;
  const more = cycle.allowedSports.length - max;
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className={cn(
        'flex shrink-0 items-center gap-0.5',
        onBar && 'rounded-sm bg-background px-0.5 text-foreground',
      )}
      data-period-sport-icons
    >
      {cycle.allowedSports.slice(0, max).map((sport) => (
        <SportIcon
          key={sport}
          sport={sport as SPORT_TYPE}
          decorative
          className="size-3.5"
        />
      ))}
      {more > 0 && <span className="text-2xs">+{more}</span>}
    </span>
  );
}
