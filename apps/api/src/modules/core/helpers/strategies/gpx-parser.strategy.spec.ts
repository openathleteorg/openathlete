import { GpxParserStrategy } from './gpx-parser.strategy';

type Point = { second: number; hr?: number; ele?: number; power?: number };

/** A track point at each given second, without the values left out */
const gpxFile = (points: Point[]) => {
  const at = (second: number) =>
    new Date(Date.UTC(2020, 0, 2, 9, 0, second)).toISOString();
  const xml = `<?xml version="1.0"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><trkseg>${points
    .map(
      ({ second, hr, ele, power }) =>
        `<trkpt lat="${45 + second / 100000}" lon="5">${
          ele === undefined ? '' : `<ele>${ele}</ele>`
        }<time>${at(second)}</time><extensions>${
          power === undefined ? '' : `<power>${power}</power>`
        }${hr === undefined ? '' : `<hr>${hr}</hr>`}</extensions></trkpt>`,
    )
    .join('')}</trkseg></trk></gpx>`;
  return Uint8Array.from(Buffer.from(xml)).buffer;
};

describe('GpxParserStrategy sensor gaps (#423)', () => {
  const parse = async (points: Point[]) =>
    (await new GpxParserStrategy().parse(gpxFile(points))).stream;

  it('bridges a short gap and keeps every channel aligned with time', async () => {
    const stream = await parse([
      { second: 0, hr: 140, ele: 200, power: 200 },
      { second: 5 },
      { second: 10, hr: 150, ele: 210, power: 220 },
    ]);
    expect(stream.time).toEqual([0, 5, 10]);
    expect(stream.heartrate).toEqual([140, 145, 150]);
    expect(stream.altitude).toEqual([200, 205, 210]);
    expect(stream.watts).toEqual([200, 210, 220]);
  });

  it('leaves a long gap open instead of moving the later values up', async () => {
    const stream = await parse([
      { second: 0, hr: 140, ele: 200, power: 200 },
      { second: 100 },
      { second: 200, hr: 150, ele: 210, power: 220 },
    ]);
    expect(stream.heartrate).toEqual([140, null, 150]);
    expect(stream.altitude).toEqual([200, null, 210]);
    expect(stream.watts).toEqual([200, null, 220]);
  });

  it('leaves out a sensor the file does not have', async () => {
    const stream = await parse([
      { second: 0, hr: 140 },
      { second: 1, hr: 141 },
    ]);
    expect(Object.keys(stream).sort()).toEqual([
      'distance',
      'heartrate',
      'latlng',
      'time',
    ]);
  });
});
