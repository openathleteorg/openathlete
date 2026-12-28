import { weatherCell, weatherCellKey } from './weather-cell';

it('gives every point of a cell the same coordinates', () => {
  const centre = weatherCell(51.05089, 13.73832);
  expect(centre).toEqual({ latitude: 51.06, longitude: 13.74 });
  expect(weatherCell(51.0691, 13.7309)).toEqual(centre);
});

it('tells the next cell apart', () => {
  expect(weatherCellKey(weatherCell(51.05089, 13.73832))).toBe('51.06|13.74');
  expect(weatherCellKey(weatherCell(51.0711, 13.73832))).toBe('51.08|13.74');
});

it('has one zero, whichever side the point is on', () => {
  const cell = weatherCell(-0.004, 0.004);
  expect(Object.is(cell.latitude, 0)).toBe(true);
  expect(weatherCellKey(cell)).toBe('0.00|0.00');
});
