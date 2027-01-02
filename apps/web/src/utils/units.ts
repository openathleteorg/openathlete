import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { formatNumber } from '@/utils/number-format';

import {
  KG_TO_LB,
  KM_TO_MI,
  METERS_PER_MILE,
  SpeedUnit,
  UnitSystem,
  formatDistance,
  localDistanceUnit,
  localSpeedUnit,
  roundImperialDistance,
  toUnitElevation,
  toUnitTemperature,
  toUnitWeight,
} from '@openathlete/shared';

const KM_PER_MILE = 1 / KM_TO_MI;

/**
 * Everything a screen needs to show values in the user's units. Values stay
 * metric in the API and in the database: only what is read or typed changes.
 */
export function unitsFor(unitSystem: UnitSystem) {
  const imperial = unitSystem === 'IMPERIAL';
  const distanceUnit = localDistanceUnit(unitSystem);
  const formatDist = (meters: number) =>
    formatDistance(meters, distanceUnit, getLocale());
  return {
    unitSystem,
    distanceUnit,
    distanceLabel: imperial ? m.miles() : m.kilometers(),
    elevationLabel: imperial ? m.feet() : m.meters(),
    weightLabel: imperial ? m.pounds() : 'kg',
    /** Shown value per stored kilogram, for fields */
    weightFactor: imperial ? KG_TO_LB : 1,
    /** "/ mi" or "/ km" */
    perDistanceLabel: imperial ? m.per_mi() : m.per_km(),
    speedLabel: imperial ? m.miles_per_hour() : m.kilometers_per_hour(),
    verticalSpeedLabel: imperial
      ? m.statistics_feet_per_hour()
      : m.statistics_metres_per_hour(),
    /** How much longer a pace reads per this system's distance than per km */
    paceFactor: imperial ? KM_PER_MILE : 1,
    /** Metres in this system's long distance unit, as a number */
    distanceValue: (meters: number) =>
      meters / (imperial ? METERS_PER_MILE : 1000),
    /** "5.00" or "5,00": metres in this system's long distance unit */
    formatDist,
    /**
     * Swims in imperial units read in yards when swum in a yard pool, else
     * in metres beside their /100 m pace; other sports as any distance
     */
    formatSportDist: (meters: number, sportSpeedUnit: SpeedUnit) => {
      if (imperial && sportSpeedUnit === 'min/100m') {
        const yards = roundImperialDistance(meters, true);
        return yards
          ? `${yards.value} ${m.yards()}`
          : `${Math.round(meters)} ${m.meters()}`;
      }
      return `${formatDist(meters)} ${imperial ? m.miles() : m.kilometers()}`;
    },
    /** "21.5 °C" or "70.7 °F" */
    formatTemp: (celsius: number) => {
      const { value, unit } = toUnitTemperature(celsius, unitSystem);
      return `${formatNumber(value, 1)} ${unit}`;
    },
    /** Whole feet or metres */
    elevation: (meters: number) => toUnitElevation(meters, unitSystem).value,
    weight: (kg: number) => toUnitWeight(kg, unitSystem).value,
    /** The sport's speed unit, in this system */
    speedUnit: (unit: SpeedUnit) => localSpeedUnit(unit, unitSystem),
  };
}

export type Units = ReturnType<typeof unitsFor>;
