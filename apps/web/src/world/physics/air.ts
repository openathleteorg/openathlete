/**
 * Air density from altitude, with the International Standard Atmosphere
 * troposphere (ISO 2533:1975, the same as the U.S. Standard Atmosphere 1976
 * below 11 km).
 */

/** Standard gravity, m/s² (3rd CGPM, 1901) */
export const STANDARD_GRAVITY = 9.80665;
/** Sea-level pressure, Pa */
const P0 = 101325;
/** Sea-level temperature, K (15 °C) */
const T0 = 288.15;
/** Temperature lapse rate, K/m */
const LAPSE = 0.0065;
/** Molar mass of dry air, kg/mol */
const MOLAR_MASS = 0.0289644;
/** Universal gas constant, J/(mol·K) */
const GAS_CONSTANT = 8.31446;

/** Pressure in Pa at an altitude in m (barometric formula, troposphere) */
export function pressureAt(altitudeM: number): number {
  return (
    P0 *
    Math.pow(
      1 - (LAPSE * altitudeM) / T0,
      (STANDARD_GRAVITY * MOLAR_MASS) / (GAS_CONSTANT * LAPSE),
    )
  );
}

/**
 * Density in kg/m³ (ideal gas law, ρ = p·M / (R·T)). Without a temperature,
 * the standard one at that altitude.
 */
export function airDensity(altitudeM: number, temperatureC?: number): number {
  const kelvin =
    temperatureC === undefined ? T0 - LAPSE * altitudeM : temperatureC + 273.15;
  return (pressureAt(altitudeM) * MOLAR_MASS) / (GAS_CONSTANT * kelvin);
}
