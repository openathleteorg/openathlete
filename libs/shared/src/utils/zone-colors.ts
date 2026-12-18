/** Grey to red, sub-zones in between: as many as a model has */
export const ZONE_COLORS = [
  '#9CA3AF',
  '#60A5FA',
  '#22C55E',
  '#84CC16',
  '#EAB308',
  '#F59E0B',
  '#F97316',
  '#EF4444',
  '#DC2626',
  '#991B1B',
];

/** A colour per zone, spread over the scale when there are fewer */
export function zonePaletteColor(index: number, count: number): string {
  if (count <= 1) return ZONE_COLORS[0];
  const position = Math.round((index * (ZONE_COLORS.length - 1)) / (count - 1));
  return ZONE_COLORS[position];
}
