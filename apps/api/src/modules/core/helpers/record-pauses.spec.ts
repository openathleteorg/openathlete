import { computeRecords } from './record';

describe('records around FIT timer pauses', () => {
  it('keeps efforts outside a pause contradicted by continuous samples', () => {
    const time = Array.from({ length: 301 }, (_, i) => i);
    const timerPaused = time.map((i) => (i >= 60 && i < 140 ? 1 : 0));
    const originalMask = [...timerPaused];
    const stream = {
      time,
      timerPaused,
      distance: time.map((i) => i * 10),
      speed: time.map(() => 10),
      watts: timerPaused.map((paused) => (paused ? 900 : 200)),
      heartrate: timerPaused.map((paused) => (paused ? 210 : 120)),
    };

    const records = computeRecords(stream, 'VIRTUAL_RIDE');

    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'SPEED', distance: 1500, value: 150 }),
        expect.objectContaining({ type: 'POWER', duration: 120, value: 200 }),
        expect.objectContaining({
          type: 'HEARTRATE',
          duration: 120,
          value: 120,
        }),
      ]),
    );
    expect(
      records.every((r) => r.endDuration! <= 60 || r.startDuration! >= 140),
    ).toBe(true);
    expect(stream.timerPaused).toEqual(originalMask);
  });

  it('does not credit a relocation across a sparse paused gap', () => {
    const time = [0, 10, 20, 30, 40, 50, 170, 180, 190, 200, 210, 220];
    const distance = [
      0, 100, 200, 300, 400, 500, 1000, 1100, 1200, 1300, 1400, 1500,
    ];
    const timerPaused = time.map((t) => (t === 50 ? 1 : 0));

    const records = computeRecords(
      { time, distance, timerPaused },
      'VIRTUAL_RIDE',
    );

    expect(records).toContainEqual(
      expect.objectContaining({ type: 'SPEED', distance: 400, value: 40 }),
    );
    expect(records.some((r) => r.type === 'SPEED' && r.distance === 1000)).toBe(
      false,
    );
  });

  it('retains elapsed time across an ordinary stationary pause', () => {
    const time = [0, 10, 20, 30, 40, 50, 170, 180, 190, 200, 210, 220];
    const distance = [
      0, 100, 200, 300, 400, 500, 500, 600, 700, 800, 900, 1000,
    ];
    const timerPaused = time.map((t) => (t === 50 ? 1 : 0));
    const speed = time.map((t) => (t === 50 ? 0 : 10));

    const records = computeRecords(
      { time, distance, timerPaused, speed },
      'VIRTUAL_RIDE',
    );

    expect(records).toContainEqual(
      expect.objectContaining({ type: 'SPEED', distance: 1000, value: 220 }),
    );
  });
});
