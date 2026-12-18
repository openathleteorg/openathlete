import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { useMemo } from 'react';

import {
  SPORT_TYPE,
  formatSpeed,
  formatSpeedUnit,
  getSportConfig,
} from '@openathlete/shared';

import { TrackKey, cadenceFactor } from './tracks';

/**
 * How the charts name a track and write its values, in the user's units:
 * pace or speed as the sport reads it, cadence per minute.
 */
export function useTrackFormat(sport: SPORT_TYPE) {
  const units = useUnits();
  return useMemo(() => {
    const config = getSportConfig(sport);
    const speedUnit = units.speedUnit(config.speedUnit);

    const label = (track: TrackKey): string => {
      switch (track) {
        case 'speed':
          return config.speedLabel === 'pace' ? m.pace() : m.speed();
        case 'gap':
          return m.gap();
        case 'power':
          return m.power();
        case 'heartrate':
          return m.heart_rate();
        case 'altitude':
          return m.altitude();
        case 'cadence':
          return m.cadence();
        case 'temperature':
          return m.temperature();
      }
    };

    const format = (track: TrackKey, value: number): string => {
      switch (track) {
        case 'speed':
        case 'gap':
          return `${formatSpeed(value, speedUnit)} ${formatSpeedUnit(speedUnit)}`;
        case 'power':
          return `${Math.round(value)} ${m.watts()}`;
        case 'heartrate':
          return `${Math.round(value)} ${m.bpm()}`;
        case 'altitude':
          return `${units.elevation(value)} ${units.elevationLabel}`;
        case 'cadence':
          return `${Math.round(value)} ${cadenceFactor(sport) === 2 ? m.ppm() : m.rpm()}`;
        case 'temperature':
          return units.formatTemp(value);
      }
    };

    return { label, format };
  }, [sport, units]);
}
