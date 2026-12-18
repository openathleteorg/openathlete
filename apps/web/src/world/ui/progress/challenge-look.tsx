import { m } from '@/paraglide/messages';
import type { ReactNode } from 'react';

import type { WorldChallengeKind } from '@openathlete/shared';

import { formatKm } from '../format';
import {
  CalendarIcon,
  ClockIcon,
  FlagIcon,
  MountainIcon,
  RoadIcon,
} from '../kit/icons';

/** Each kind of challenge: its icon and colour, wherever it shows */
export const CHALLENGE_LOOK: Record<
  WorldChallengeKind,
  { icon: ReactNode; color: string }
> = {
  distance: { icon: <RoadIcon />, color: 'var(--w-sky)' },
  time: { icon: <ClockIcon />, color: 'var(--w-mint)' },
  ascent: { icon: <MountainIcon />, color: 'var(--w-mango)' },
  climbs: { icon: <MountainIcon />, color: 'var(--w-rose)' },
  sprints: { icon: <FlagIcon />, color: 'var(--w-sun)' },
  days: { icon: <CalendarIcon />, color: 'var(--w-sky)' },
};

/** "Ride 60 km", "Climb 600 m"… */
export function challengeLabel(kind: WorldChallengeKind, target: number) {
  switch (kind) {
    case 'distance':
      return m.world_challenge_distance({ km: formatKm(target, 0) });
    case 'time':
      return m.world_challenge_time({ hours: target / 3600 });
    case 'ascent':
      return m.world_challenge_ascent({ meters: target });
    case 'climbs':
      return m.world_challenge_climbs({ count: target });
    case 'sprints':
      return m.world_challenge_sprints({ count: target });
    case 'days':
      return m.world_challenge_days({ count: target });
  }
}
