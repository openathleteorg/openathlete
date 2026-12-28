/** About 2 km: as fine as the finest models Open-Meteo serves in Europe */
const CELL_DEGREES = 0.02;

/** The grid cell of a point, as the coordinates Open-Meteo is asked with */
export type WeatherCell = {
  latitude: number;
  longitude: number;
};

/**
 * The cell a point falls into. Every point of a cell gives the same two
 * numbers, to the last bit: they key the stored forecast.
 */
export function weatherCell(latitude: number, longitude: number): WeatherCell {
  return { latitude: snap(latitude), longitude: snap(longitude) };
}

/** A cell as one string, for maps and sets */
export function weatherCellKey(cell: WeatherCell): string {
  return `${cell.latitude.toFixed(2)}|${cell.longitude.toFixed(2)}`;
}

// Through toFixed: a multiple of 0.02 carries a float tail (51.06 comes out as
// 51.06000000000001). The + 0 turns -0 into 0
function snap(degrees: number): number {
  return (
    Number((Math.round(degrees / CELL_DEGREES) * CELL_DEGREES).toFixed(2)) + 0
  );
}
