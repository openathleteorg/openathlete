import { isPlausibleRecord } from './record-plausibility';

describe('isPlausibleRecord', () => {
  it('refuses a run faster than any human', () => {
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 1000, value: 90 },
        'RUNNING',
      ),
    ).toBe(false);
  });

  it('keeps the same time on a bike', () => {
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 1000, value: 90 },
        'CYCLING',
      ),
    ).toBe(true);
  });

  it('keeps a fast amateur', () => {
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 5000, value: 1000 },
        'TRAIL_RUNNING',
      ),
    ).toBe(true);
  });

  it('refuses impossible power and heart rate', () => {
    expect(
      isPlausibleRecord(
        { type: 'POWER', duration: 3600, value: 900 },
        'CYCLING',
      ),
    ).toBe(false);
    expect(
      isPlausibleRecord(
        { type: 'HEARTRATE', duration: 60, value: 255 },
        'RUNNING',
      ),
    ).toBe(false);
  });

  it('refuses a virtual ride faster than any human', () => {
    // A course jump: 400 m covered in 0.4 s, over 3000 km/h
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 400, value: 0.4 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(false);
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 1000, value: 2 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(false);
  });

  it('keeps a fast virtual-ride segment and its real-ride twin', () => {
    // 400 m in 12 s is a 120 km/h sprint descent: fast, but possible
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 400, value: 12 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(true);
    expect(
      isPlausibleRecord({ type: 'SPEED', distance: 400, value: 12 }, 'CYCLING'),
    ).toBe(true);
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 1000, value: 0.4 },
        'CYCLING',
      ),
    ).toBe(false);
  });

  it('refuses a descent faster than any bike can be ridden', () => {
    // Course jumps left over from the 126-148 km/h band: 800 m in 19.6 s
    // (146 km/h), and the long "fastest 5 km" they drag along
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 800, value: 19.64 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(false);
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 5000, value: 128.76 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(false);
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 1000, value: 26.97 },
        'CYCLING',
      ),
    ).toBe(false);
  });

  it('refuses a short power spike on a virtual ride, keeps a real sprint outdoors', () => {
    // A spiking sample held for a second drags up the best 5 s average
    expect(
      isPlausibleRecord(
        { type: 'POWER', duration: 5, value: 2084 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(false);
    expect(
      isPlausibleRecord(
        { type: 'POWER', duration: 15, value: 1800 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(false);
    expect(
      isPlausibleRecord(
        { type: 'POWER', duration: 5, value: 1800 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(true);
    // A track sprinter holds this; nobody holds 2,900 W
    expect(
      isPlausibleRecord({ type: 'POWER', duration: 5, value: 2084 }, 'CYCLING'),
    ).toBe(true);
    expect(
      isPlausibleRecord({ type: 'POWER', duration: 5, value: 2900 }, 'CYCLING'),
    ).toBe(false);
    // Past the short durations both share the same ceilings
    expect(
      isPlausibleRecord(
        { type: 'POWER', duration: 3600, value: 900 },
        'VIRTUAL_RIDE',
      ),
    ).toBe(false);
  });

  it('leaves a velomobile out of the cycling speed ceiling', () => {
    expect(
      isPlausibleRecord(
        { type: 'SPEED', distance: 1000, value: 26.97 },
        'VELOMOBILE',
      ),
    ).toBe(true);
  });
});

describe('climbing speed records', () => {
  it('keeps what a fast mountain runner climbs, not a lift', () => {
    const vam = (duration: number, value: number) =>
      isPlausibleRecord(
        { type: 'VERTICAL_SPEED', duration, value },
        'TRAIL_RUNNING',
      );
    expect(vam(1800, 1500)).toBe(true);
    expect(vam(1800, 2500)).toBe(false);
    // No limit for durations without climbing records
    expect(vam(60, 2900)).toBe(false);
  });
});
