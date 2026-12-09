/**
 * Coggan's seven power levels, as fractions of FTP (Allen and Coggan,
 * Training and Racing with a Power Meter, 2nd ed., 2010, ch. 3): what World
 * colours the power ring and the session blocks by.
 */
export type PowerZone = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Lower bound of zones 2 to 7, as a fraction of FTP */
const ZONE_FLOORS = [0.56, 0.76, 0.91, 1.06, 1.21, 1.51] as const;

export function powerZone(watts: number, ftpW: number): PowerZone {
  const ratio = watts / ftpW;
  let zone = 1;
  for (const floor of ZONE_FLOORS) if (ratio >= floor) zone += 1;
  return zone as PowerZone;
}

/** The zone's colour, a World token */
export const zoneColor = (zone: PowerZone) => `var(--w-z${zone})`;
