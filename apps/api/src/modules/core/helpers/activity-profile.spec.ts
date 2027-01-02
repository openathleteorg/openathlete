import { ActivityStream, SPORT_TYPE } from '@openathlete/shared';

import { ProfileBin, activityProfile } from './activity-profile';

/** One sample every 5 s at `speed` m/s on a steady grade */
function steady(minutes: number, speed: number, grade = 0): ActivityStream {
  const samples = (minutes * 60) / 5;
  return {
    time: Array.from({ length: samples }, (_, i) => i * 5),
    distance: Array.from({ length: samples }, (_, i) => i * 5 * speed),
    altitude: Array.from(
      { length: samples },
      (_, i) => 1000 + i * 5 * speed * grade,
    ),
  };
}

/** The slope most of the outing sits on: smoothing bends its two ends */
const dominant = (bins: ProfileBin[]) =>
  [...bins].sort((a, b) => b.seconds - a.seconds)[0];

describe('activityProfile', () => {
  it('reads the vertical speed of a climb', () => {
    // 2 m/s at 10%: 0.2 m/s of climb, 720 m/h
    const bin = dominant(
      activityProfile(steady(30, 2, 0.1), SPORT_TYPE.TRAIL_RUNNING),
    );
    expect(bin.bin).toBe(10);
    expect(bin.value).toBeCloseTo(720, -1);
  });

  it('files a descent under a negative slope, in positive metres', () => {
    const bin = dominant(
      activityProfile(steady(30, 3, -0.1), SPORT_TYPE.RUNNING),
    );
    expect(bin.bin).toBe(-10);
    expect(bin.value).toBeCloseTo(1080, -1);
  });

  it('leaves flat ground out of the slopes', () => {
    expect(activityProfile(steady(30, 3), SPORT_TYPE.RUNNING)).toEqual([]);
  });

  it('skips the warm-up of the heart rate and sorts by speed', () => {
    const stream = steady(20, 3);
    stream.gap = stream.time!.map(() => 3);
    stream.heartrate = stream.time!.map((t) => (t < 300 ? 100 : 150));
    const speed = activityProfile(stream, SPORT_TYPE.RUNNING).filter(
      ({ kind }) => kind === 'SPEED',
    );
    // 10.8 km/h, in half km/h
    expect(speed).toEqual([
      { kind: 'SPEED', bin: 21, seconds: expect.any(Number), value: 150 },
    ]);
  });

  it('sees a pace fading and a heart rate rising on a long outing', () => {
    const stream = steady(65, 3);
    const span = 3900;
    stream.gap = stream.time!.map((t) => (t < span / 3 ? 3 : 2.7));
    stream.heartrate = stream.time!.map((t) => (t < span / 3 ? 140 : 154));
    const profile = activityProfile(stream, SPORT_TYPE.RUNNING);
    expect(
      profile.find(({ kind }) => kind === 'DRIFT_PACE')?.value,
    ).toBeCloseTo(10, 0);
    expect(
      profile.find(({ kind }) => kind === 'DRIFT_HEARTRATE')?.value,
    ).toBeCloseTo(10, 0);
  });

  it.each([SPORT_TYPE.RUNNING, SPORT_TYPE.TRAIL_RUNNING])(
    'measures ground contact drift on a long %s while skipping gaps',
    (sport) => {
      const stream: ActivityStream = {
        time: [0, 300, 1200, 2400, 2700, 3600],
        stanceTime: [200, null, 200, 220, null, 220],
      };
      const bin = activityProfile(stream, sport).find(
        ({ kind }) => kind === 'DRIFT_GROUND_CONTACT',
      );
      expect(bin).toMatchObject({ bin: 0, seconds: 3600 });
      expect(bin?.value).toBeCloseTo(10);
    },
  );

  it('weights ground contact time by the duration of each sample', () => {
    const stream: ActivityStream = {
      time: [0, 300, 1200, 2400, 2700, 3600],
      stanceTime: [200, 240, 200, 220, 260, 260],
    };
    const bin = activityProfile(stream, SPORT_TYPE.RUNNING).find(
      ({ kind }) => kind === 'DRIFT_GROUND_CONTACT',
    );
    expect(bin?.value).toBeCloseTo(((250 - 230) / 230) * 100);
  });

  it('requires an hour and valid ground contact samples in both thirds', () => {
    const stream: ActivityStream = {
      time: [0, 1200, 2400, 3599],
      stanceTime: [200, 200, 220, 220],
    };
    const contact = () =>
      activityProfile(stream, SPORT_TYPE.RUNNING).find(
        ({ kind }) => kind === 'DRIFT_GROUND_CONTACT',
      );
    expect(contact()).toBeUndefined();
    stream.time![3] = 3600;
    expect(contact()?.value).toBeCloseTo(10);
    stream.stanceTime![0] = null;
    expect(contact()).toBeUndefined();
    stream.stanceTime![0] = 200;
    stream.stanceTime![2] = null;
    expect(contact()).toBeUndefined();
    delete stream.stanceTime;
    expect(contact()).toBeUndefined();
  });

  it('does not calculate ground contact drift for cycling', () => {
    const stream: ActivityStream = {
      time: [0, 1200, 2400, 3600],
      stanceTime: [200, 200, 220, 220],
    };
    expect(
      activityProfile(stream, SPORT_TYPE.CYCLING).some(
        ({ kind }) => kind === 'DRIFT_GROUND_CONTACT',
      ),
    ).toBe(false);
  });

  it('has no drift on a short outing', () => {
    const stream = steady(30, 3);
    stream.gap = stream.time!.map(() => 3);
    stream.heartrate = stream.time!.map(() => 150);
    expect(
      activityProfile(stream, SPORT_TYPE.RUNNING).some(({ kind }) =>
        kind.startsWith('DRIFT'),
      ),
    ).toBe(false);
  });

  it('reads power on a bike', () => {
    const stream = steady(20, 8);
    stream.watts = stream.time!.map(() => 205);
    stream.heartrate = stream.time!.map(() => 140);
    const power = activityProfile(stream, SPORT_TYPE.CYCLING).find(
      ({ kind }) => kind === 'POWER',
    );
    expect(power).toMatchObject({ bin: 20, value: 140 });
  });

  it('reads heart rate by speed and power on the flat stretches of a run', () => {
    // 15 minutes on the flat at 150 beats, then 15 up a 10 % slope at 170
    const flat = steady(15, 3);
    const climb = steady(15, 3, 0.1);
    const stream: ActivityStream = {
      time: [...flat.time!, ...climb.time!.map((t) => t + 900)],
      distance: [...flat.distance!, ...climb.distance!.map((d) => d + 2700)],
      altitude: [...flat.altitude!, ...climb.altitude!],
    };
    stream.gap = stream.time!.map(() => 3);
    stream.watts = stream.time!.map(() => 305);
    stream.heartrate = stream.time!.map((t) => (t < 900 ? 150 : 170));
    const profile = activityProfile(stream, SPORT_TYPE.TRAIL_RUNNING);
    const of = (wanted: string) =>
      profile.filter(({ kind }) => kind === wanted);
    // The whole run by speed, as before: 150 and 170 beats at 10.8 km/h
    expect(of('SPEED')[0].value).toBeGreaterThan(160);
    // The flat part only: the climb and its heart rate stay out
    expect(of('FLAT_SPEED')).toHaveLength(1);
    expect(of('FLAT_SPEED')[0]).toMatchObject({ bin: 21 });
    expect(of('FLAT_SPEED')[0].value).toBeCloseTo(150, 0);
    expect(of('FLAT_POWER')[0]).toMatchObject({ bin: 30 });
    expect(of('FLAT_POWER')[0].value).toBeCloseTo(150, 0);
    // Running power stays out of the whole-outing power bands of a bike
    expect(of('POWER')).toEqual([]);
  });

  it('takes a run without altitude as flat all along', () => {
    const stream = steady(20, 3);
    delete stream.altitude;
    stream.gap = stream.time!.map(() => 3);
    stream.heartrate = stream.time!.map(() => 150);
    expect(
      activityProfile(stream, SPORT_TYPE.RUNNING).find(
        ({ kind }) => kind === 'FLAT_SPEED',
      ),
    ).toMatchObject({ bin: 21, value: 150 });
  });

  it('stays out of sports slope and pace do not describe', () => {
    expect(activityProfile(steady(30, 1, 0.1), SPORT_TYPE.SWIMMING)).toEqual(
      [],
    );
  });
});

describe('cycling profile eligibility', () => {
  it.each([
    SPORT_TYPE.CYCLING,
    SPORT_TYPE.GRAVEL_RIDE,
    SPORT_TYPE.MOUNTAIN_BIKE_RIDE,
    SPORT_TYPE.VIRTUAL_RIDE,
  ])('shares the same cycling profiles for %s', (sport) => {
    const stream = steady(70, 6, 0.03);
    stream.watts = stream.time!.map(() => 200);
    stream.heartrate = stream.time!.map((t) => (t < 2100 ? 140 : 154));
    const bins = activityProfile(stream, sport);
    expect(bins).toEqual(activityProfile(stream, SPORT_TYPE.CYCLING));
    expect(bins.find(({ kind }) => kind === 'POWER')).toMatchObject({
      bin: 20,
      value: expect.any(Number),
    });
    expect(bins.some(({ kind }) => kind === 'GRADE')).toBe(true);
    expect(
      bins.find(({ kind }) => kind === 'DRIFT_HEARTRATE')?.value,
    ).toBeCloseTo(10, 0);
  });

  it('reads virtual power and pulse without GPS or route data', () => {
    const stream = steady(70, 6);
    delete stream.distance;
    delete stream.altitude;
    stream.watts = stream.time!.map(() => 200);
    stream.heartrate = stream.time!.map(() => 140);
    const bins = activityProfile(stream, SPORT_TYPE.VIRTUAL_RIDE);
    expect(bins.map(({ kind }) => kind).sort()).toEqual([
      'DRIFT_HEARTRATE',
      'DRIFT_POWER',
      'POWER',
    ]);
  });

  it('keeps virtual HR and terrain when power is absent', () => {
    const stream = steady(70, 6, 0.03);
    stream.heartrate = stream.time!.map(() => 140);
    const bins = activityProfile(stream, SPORT_TYPE.VIRTUAL_RIDE);
    expect(bins.some(({ kind }) => kind === 'GRADE')).toBe(true);
    expect(bins.some(({ kind }) => kind === 'DRIFT_HEARTRATE')).toBe(true);
    expect(
      bins.some(({ kind }) => kind === 'POWER' || kind === 'DRIFT_POWER'),
    ).toBe(false);
  });

  it('does not invent a power/HR profile when HR is absent', () => {
    const stream = steady(30, 6);
    stream.watts = stream.time!.map(() => 200);
    expect(activityProfile(stream, SPORT_TYPE.VIRTUAL_RIDE)).toEqual([]);
  });

  it.each([
    SPORT_TYPE.E_BIKE_RIDE,
    SPORT_TYPE.E_MOUNTAIN_BIKE_RIDE,
    SPORT_TYPE.HANDCYCLE,
    SPORT_TYPE.VELOMOBILE,
  ])('keeps the current model eligibility unchanged for %s', (sport) => {
    const stream = steady(70, 6, 0.03);
    stream.watts = stream.time!.map(() => 200);
    stream.heartrate = stream.time!.map(() => 140);
    expect(activityProfile(stream, sport)).toEqual([]);
  });
});

describe('activityProfile over a sensor gap (#423)', () => {
  it('reads no slope where the altitude is missing', () => {
    const climb = steady(30, 2, 0.1);
    const altitude = climb.altitude!.map((a, i) =>
      i >= 100 && i < 200 ? null : a,
    );
    const whole = activityProfile(climb, SPORT_TYPE.TRAIL_RUNNING);
    const bins = activityProfile(
      { ...climb, altitude },
      SPORT_TYPE.TRAIL_RUNNING,
    );
    expect(dominant(bins).bin).toBe(10);
    expect(dominant(bins).value).toBeCloseTo(720, -1);
    expect(dominant(bins).seconds).toBeLessThan(dominant(whole).seconds);
    // Nothing read against 0 m
    expect(Math.max(...bins.map(({ bin }) => Math.abs(bin)))).toBe(10);
  });

  it('averages the heart rate measured only', () => {
    const stream = steady(20, 3);
    stream.gap = stream.time!.map(() => 3);
    stream.heartrate = stream.time!.map((t) =>
      t >= 600 && t < 900 ? null : 150,
    );
    expect(
      activityProfile(stream, SPORT_TYPE.RUNNING).filter(
        ({ kind }) => kind === 'SPEED',
      ),
    ).toEqual([
      { kind: 'SPEED', bin: 21, seconds: expect.any(Number), value: 150 },
    ]);
  });
});
