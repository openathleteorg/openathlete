/** Rep distances of the table, in metres: what a track session is made of. */
export const REP_DISTANCES = [100, 200, 300, 400, 500, 600, 800, 1000] as const;
/** Rep durations, in seconds, for sessions run by time (30/30, 1'/1'). */
export const REP_DURATIONS = [30, 60] as const;
/** Intensities offered, in % of VMA. */
export const INTENSITIES = [80, 85, 90, 95, 100, 105, 110] as const;

const DEFAULT_VMAS = Array.from({ length: 13 }, (_, i) => 10 + i);

/** Seconds to cover `meters` at `percent` % of a VMA in km/h. */
export function repSeconds(vma: number, percent: number, meters: number) {
  return meters / ((vma * percent) / 100 / 3.6);
}

/** Metres covered in `seconds` at `percent` % of a VMA in km/h. */
export function repMeters(vma: number, percent: number, seconds: number) {
  return ((vma * percent) / 100 / 3.6) * seconds;
}

/**
 * The VMAs typed for a group ("14, 15.5 17,5"), sorted, or 10 to 22 km/h
 * when none is readable. Commas are decimal marks when followed by a digit
 * and no space, as French and German coaches type them.
 */
export function parseVmas(input: string): number[] {
  const values = (
    input.replace(/(\d),(\d)/g, '$1.$2').match(/\d+(\.\d+)?/g) ?? []
  )
    .map(Number)
    .filter((value) => value >= 6 && value <= 26);
  return values.length
    ? [...new Set(values)].sort((a, b) => a - b)
    : DEFAULT_VMAS;
}
