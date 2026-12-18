import { m } from '@/paraglide/messages';

import type { SensorRole } from '../devices/transport';

export const ROLE_LABELS: Record<SensorRole, () => string> = {
  trainer: m.world_role_trainer,
  power: m.world_role_power,
  cadence: m.world_role_cadence,
  heartRate: m.world_role_heart_rate,
};
