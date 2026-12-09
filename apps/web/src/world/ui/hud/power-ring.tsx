import { m } from '@/paraglide/messages';
import { useEffect, useRef, useState } from 'react';

import { powerZone } from '../../workout/zones';
import { Chip } from '../kit';
import { ringState } from './ring-state';

const RADIUS = 80;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** The hero number: 1 s power and W/kg, in the middle, at the top */
export function PowerRing({
  powerW,
  band,
  ftpW,
  massKg = null,
}: {
  powerW: number | null;
  band: [number, number] | null;
  ftpW: number | null;
  massKg?: number | null;
}) {
  const zone = powerW !== null && ftpW ? powerZone(powerW, ftpW) : null;
  const { empty, color } = ringState(powerW, band, zone);

  // A change of zone makes the ring beat once; the number never animates
  const [beat, setBeat] = useState(0);
  const lastZone = useRef(zone);
  useEffect(() => {
    if (zone !== null && lastZone.current !== null && zone !== lastZone.current)
      setBeat((n) => n + 1);
    lastZone.current = zone;
  }, [zone]);

  return (
    <div className="w-power" key={beat} data-beat={beat > 0 || undefined}>
      <svg viewBox="0 0 176 176" aria-hidden>
        <circle cx="88" cy="88" r="74" fill="var(--w-panel)" />
        <circle
          cx="88"
          cy="88"
          r={RADIUS}
          fill="none"
          stroke="var(--w-panel)"
          strokeWidth="14"
        />
        <circle
          cx="88"
          cy="88"
          r={RADIUS}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * empty}
        />
      </svg>
      <div className="relative">
        <div className="w-power-watts">{powerW ?? '–'}</div>
        <div className="w-power-unit">
          {powerW !== null && massKg
            ? m.world_hud_watts_per_kg({ wkg: (powerW / massKg).toFixed(1) })
            : m.world_hud_watts()}
        </div>
      </div>
      {zone && <Chip zone={zone}>Z{zone}</Chip>}
    </div>
  );
}
