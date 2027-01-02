import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { formatNumber } from '@/utils/number-format';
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
        case 'wbal':
          return m.wbal();
        case 'torque':
          return m.torque();
        case 'heartrate':
          return m.heart_rate();
        case 'altitude':
          return m.altitude();
        case 'cadence':
          return m.cadence();
        case 'temperature':
          return m.temperature();
        case 'verticalOscillation':
          return m.vertical_oscillation();
        case 'verticalRatio':
          return m.vertical_ratio();
        case 'stepLength':
          return m.step_length();
        case 'respiration':
          return m.respiration();
        case 'stanceTime':
          return m.ground_contact_time();
        case 'leftRightBalance':
          return m.left_right_balance();
        case 'dfaAlpha1':
          return m.dfa_alpha1();
      }
    };

    const format = (track: TrackKey, value: number): string => {
      switch (track) {
        case 'speed':
        case 'gap':
          return `${formatSpeed(value, speedUnit, getLocale())} ${formatSpeedUnit(speedUnit)}`;
        case 'power':
          return `${Math.round(value)} ${m.watts()}`;
        case 'wbal':
          return `${formatNumber(value / 1000, 1)} kJ`;
        case 'torque':
          return `${Math.round(value)} Nm`;
        case 'heartrate':
          return `${Math.round(value)} ${m.bpm()}`;
        case 'altitude':
          return `${units.elevation(value)} ${units.elevationLabel}`;
        case 'cadence':
          return `${Math.round(value)} ${cadenceFactor(sport) === 2 ? m.ppm() : m.rpm()}`;
        case 'temperature':
          return units.formatTemp(value);
        case 'verticalOscillation':
          return `${value.toFixed(0)} mm`;
        case 'verticalRatio':
          return `${formatNumber(value, 1)} %`;
        case 'stepLength':
          return `${formatNumber(value / 1000, 2)} m`;
        case 'respiration':
          return `${value.toFixed(0)} /min`;
        case 'stanceTime':
          return `${Math.round(value)} ms`;
        case 'leftRightBalance': {
          // Stored as the right share, written left first like the label
          const right = Math.round(value);
          return `${100 - right} / ${right} %`;
        }
        case 'dfaAlpha1':
          return formatNumber(value, 2);
      }
    };

    return { label, format };
  }, [sport, units]);
}
