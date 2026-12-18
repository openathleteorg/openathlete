import { missingTargetLine } from '@/utils/missing-targets';
import { cn } from '@/utils/shadcn';

import { AthleteMissingTargets } from '@openathlete/shared';

/** One line per athlete a session was refused for, with what they lack */
export function MissingTargetsList({
  athletes,
  className,
}: {
  athletes: AthleteMissingTargets[];
  className?: string;
}) {
  return (
    <ul className={cn('space-y-0.5', className)} data-missing-targets>
      {athletes.map((athlete) => (
        <li
          key={athlete.athleteId}
          data-missing-targets-athlete={athlete.athleteId}
        >
          {missingTargetLine(athlete)}
        </li>
      ))}
    </ul>
  );
}
