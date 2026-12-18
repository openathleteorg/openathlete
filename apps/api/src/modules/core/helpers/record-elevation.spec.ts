import { computeRecords } from './record';

describe('elevation gain record integrity', () => {
  const time = Array.from({ length: 201 }, (_, i) => i);
  const stream = {
    time,
    distance: time.map((i) => i * 10),
    watts: time.map(() => 170),
    heartrate: time.map(() => 130),
  };

  it('uses a continuous altitude series on a virtual ride without GPS', () => {
    const altitude = time.map((i) => -50 + i);

    const records = computeRecords({ ...stream, altitude }, 'VIRTUAL_RIDE');

    expect(records).toContainEqual(
      expect.objectContaining({
        type: 'ELEVATION_GAIN',
        distance: 1500,
        value: 150,
      }),
    );
  });

  it('rejects windows over both edges of an altitude spike and keeps valid windows', () => {
    const altitude = time.map((i) => (i === 100 ? i + 9700 : i));

    const records = computeRecords({ ...stream, altitude }, 'VIRTUAL_RIDE');
    const elevation = records.filter(
      (record) => record.type === 'ELEVATION_GAIN',
    );

    expect(elevation).toContainEqual(
      expect.objectContaining({ distance: 800, value: 80 }),
    );
    expect(elevation.some((record) => record.distance === 1000)).toBe(false);
    expect(
      elevation.every(
        (record) => record.endDuration! < 100 || record.startDuration! > 100,
      ),
    ).toBe(true);
    expect(
      records.filter((record) => record.type !== 'ELEVATION_GAIN'),
    ).toEqual(computeRecords(stream, 'VIRTUAL_RIDE'));
  });

  it('resumes collecting gain after an isolated missing altitude sample', () => {
    const altitude = time.map((i) => (i === 10 ? NaN : i));

    const records = computeRecords({ ...stream, altitude }, 'VIRTUAL_RIDE');

    expect(records).toContainEqual(
      expect.objectContaining({
        type: 'ELEVATION_GAIN',
        distance: 1500,
        value: 150,
        startDuration: 11,
      }),
    );
  });
});
