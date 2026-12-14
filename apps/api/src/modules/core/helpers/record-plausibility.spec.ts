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

  it('refuses a short-duration power spike a human could not hold', () => {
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
        'CYCLING',
      ),
    ).toBe(false);
    // And keeps what a sprinter can actually hold
    expect(
      isPlausibleRecord({ type: 'POWER', duration: 5, value: 1800 }, 'CYCLING'),
    ).toBe(true);
    expect(
      isPlausibleRecord(
        { type: 'POWER', duration: 60, value: 1100 },
        'CYCLING',
      ),
    ).toBe(true);
  });
});
