/** Below it, a crank barely turning divides the power by almost nothing */
const MIN_CADENCE_RPM = 20;

/**
 * Torque at the crank in Nm: power over angular velocity,
 * P / (2 pi x rpm / 60), averaged over a pedal stroke as both channels are.
 *
 * Null where the cadence is missing or under 20 rpm (coasting, a standing
 * start) and where the power is missing. 0 W while pedalling is
 * a real 0 Nm.
 */
export function torqueStream(
  watts: (number | null)[],
  cadence: (number | null)[],
): (number | null)[] {
  return watts.map((power, i) => {
    const rpm = cadence[i];
    if (
      typeof power !== 'number' ||
      typeof rpm !== 'number' ||
      !Number.isFinite(power) ||
      !Number.isFinite(rpm) ||
      rpm < MIN_CADENCE_RPM
    )
      return null;
    return (power * 60) / (2 * Math.PI * rpm);
  });
}
