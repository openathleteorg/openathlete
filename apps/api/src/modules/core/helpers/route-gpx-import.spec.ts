import { activityToGpx } from './activity-gpx';
import { prepareRouteGpx } from './route-gpx-import';

const gpx = (body: string) =>
  Buffer.from(
    `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`,
  );
const point = (tag: string, lat: number, ele?: number) =>
  `<${tag} lat="${lat}" lon="13.7">${ele === undefined ? '' : `<ele>${ele}</ele>`}</${tag}>`;

describe('prepareRouteGpx', () => {
  it('keeps a planned route without times or altitude', () => {
    // Two points 11 km apart: a plan, not a GPS glitch
    const route = prepareRouteGpx(
      gpx(
        `<rte><name> Heath </name>${point('rtept', 51)}${point('rtept', 51.1)}</rte>`,
      ),
    );
    expect(route).toEqual({
      name: 'Heath',
      sport: null,
      distance: expect.any(Number),
      elevationGain: null,
      points: [
        [51, 13.7, null],
        [51.1, 13.7, null],
      ],
    });
    expect(route.distance).toBeGreaterThan(11_000);
    expect(route.distance).toBeLessThan(11_200);
  });

  it('reads the sport, if it is one with routes', () => {
    const sportOf = (type: string) =>
      prepareRouteGpx(
        gpx(
          `<trk><type>${type}</type><trkseg>${point('trkpt', 51)}${point('trkpt', 51.001)}</trkseg></trk>`,
        ),
      ).sport;
    expect(sportOf('gravel_cycling')).toBe('GRAVEL_RIDE');
    expect(sportOf('roller_ski')).toBe('ROLLER_SKI');
    expect(sportOf('resort_skiing')).toBeNull();
    expect(sportOf('virtual_ride')).toBeNull();
    expect(sportOf('swimming')).toBeNull();
  });

  it('takes the first track with points, before any route', () => {
    const route = prepareRouteGpx(
      gpx(
        `<metadata><name>File</name></metadata><rte>${point('rtept', 40)}${point('rtept', 41)}</rte><trk/><trk><trkseg>${point('trkpt', 51, 100)}${point('trkpt', 51.001, 130)}</trkseg><trkseg>${point('trkpt', 51.002, 120)}</trkseg></trk>`,
      ),
    );
    expect(route.name).toBe('File');
    expect(route.elevationGain).toBe(30);
    expect(route.points).toEqual([
      [51, 13.7, 100],
      [51.001, 13.7, 130],
      [51.002, 13.7, 120],
    ]);
  });

  it('leaves out the times and heart rate of a recording', () => {
    const file = activityToGpx(
      { name: 'Run', startDate: new Date('2026-01-01'), sport: 'RUNNING' },
      {
        time: [0, 60],
        latlng: [
          [51, 13.7],
          [51.001, 13.7],
        ],
        heartrate: [120, 150],
      },
    )!;
    expect(JSON.stringify(prepareRouteGpx(Buffer.from(file)))).not.toMatch(
      /2026|150/,
    );
  });

  it.each([
    ['no XML', Buffer.from('hello')],
    ['only waypoints', gpx(point('wpt', 51))],
    ['one point', gpx(`<rte>${point('rtept', 51)}</rte>`)],
    [
      'points that go nowhere',
      gpx(`<rte>${point('rtept', 51)}${point('rtept', 51)}</rte>`),
    ],
    [
      'positions out of range',
      gpx(`<rte>${point('rtept', 151)}${point('rtept', 152)}</rte>`),
    ],
  ])('refuses a file with %s', (_, file) => {
    expect(() => prepareRouteGpx(file)).toThrow('GPX_INVALID');
  });

  it('refuses a way longer than any run', () => {
    const points = Array.from({ length: 100 }, (_, i) =>
      point('rtept', i % 2 ? 51 : 51.5),
    ).join('');
    expect(() => prepareRouteGpx(gpx(`<rte>${points}</rte>`))).toThrow(
      'GPX_LIMIT',
    );
  });
});
