import { m } from '@/paraglide/messages';

import { SPORT_TYPE } from '@openathlete/shared';

export function SimulatedRecordsLabel({ sport }: { sport: SPORT_TYPE | null }) {
  return sport === SPORT_TYPE.VIRTUAL_RIDE ? (
    <span className="text-muted-foreground text-xs" data-simulated-records>
      {m.records_simulated()}
    </span>
  ) : null;
}
