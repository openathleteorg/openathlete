import { describe, expect, it } from 'vitest';

import { hex } from '../bytes';
import { crankRate } from '../revolutions';
import {
  parseCscMeasurement,
  parseCyclingPowerMeasurement,
} from './cycling-power';
import {
  ftmsSimulation,
  ftmsTargetPower,
  parseControlPointResponse,
  parseFitnessMachineFeature,
  parseIndoorBikeData,
  parseSupportedPowerRange,
} from './ftms';
import { parseHeartRateMeasurement } from './heart-rate';

describe('FTMS Indoor Bike Data', () => {
  it('reads speed, cadence, power and heart rate', () => {
    // Flags 0x0244: cadence (bit 2), power (6), heart rate (9); bit 0 clear,
    // so speed comes first
    const data = parseIndoorBikeData(hex('44 02 ac 0d b4 00 fa 00 8c'));
    expect(data).toEqual({
      speedKmh: 35,
      cadenceRpm: 90,
      powerW: 250,
      heartRateBpm: 140,
    });
  });

  it('has no speed when More Data is set', () => {
    // Flags 0x0041: More Data and power only
    expect(parseIndoorBikeData(hex('41 00 2c 01'))).toEqual({ powerW: 300 });
  });

  it('skips the fields it does not use to reach the later ones', () => {
    // Speed, average speed (1), distance (4), resistance (5), power (6),
    // energy (8), elapsed time (11)
    const data = parseIndoorBikeData(
      hex('72 09 e8 03 d0 07 10 27 00 05 00 c8 00 0a 00 ff ff ff 3c 00'),
    );
    expect(data).toEqual({
      speedKmh: 10,
      averageSpeedKmh: 20,
      distanceM: 10000,
      resistanceLevel: 5,
      powerW: 200,
      energyKcal: 10,
      elapsedS: 60,
    });
  });

  it('drops a field cut short instead of throwing', () => {
    expect(parseIndoorBikeData(hex('44 02 ac 0d b4'))).toEqual({
      speedKmh: 35,
    });
  });
});

describe('FTMS features and control point', () => {
  it('reads the target setting features', () => {
    // Machine: cadence (1), power (14). Target: power (3), simulation (13)
    const features = parseFitnessMachineFeature(hex('02 40 00 00 08 20 00 00'));
    expect(features).toMatchObject({
      cadence: true,
      power: true,
      heartRate: false,
      targetPower: true,
      targetResistance: false,
      simulation: true,
    });
  });

  it('reads the supported power range', () => {
    expect(parseSupportedPowerRange(hex('00 00 dc 05 01 00'))).toEqual({
      minW: 0,
      maxW: 1500,
      incrementW: 1,
    });
  });

  it('encodes a target power', () => {
    expect(ftmsTargetPower(250)).toEqual(hex('05 fa 00'));
    expect(ftmsTargetPower(-10)).toEqual(hex('05 00 00'));
  });

  it('encodes the simulation parameters at their resolutions', () => {
    // Wind -2.5 m/s, grade 5.25 %, Crr 0.004, Cw 0.51 kg/m
    expect(
      ftmsSimulation({
        windSpeedMs: -2.5,
        gradePercent: 5.25,
        crr: 0.004,
        windResistanceKgM: 0.51,
      }),
    ).toEqual(hex('11 3c f6 0d 02 28 33'));
  });

  it('reads a control point response', () => {
    expect(parseControlPointResponse(hex('80 05 01'))).toEqual({
      requestOp: 5,
      result: 1,
    });
    expect(parseControlPointResponse(hex('05 00'))).toBeNull();
  });
});

describe('Cycling Power Measurement', () => {
  it('reads power, left balance and crank data', () => {
    // Flags 0x0023: balance (0) referenced to the left (1), crank data (5)
    const data = parseCyclingPowerMeasurement(
      hex('23 00 c8 00 64 0a 00 00 04'),
    );
    expect(data.powerW).toBe(200);
    expect(data.balanceRightPercent).toBe(50);
    expect(data.crank).toEqual({ revolutions: 10, eventTimeS: 1 });
  });

  it('reads wheel times in 1/2048 s', () => {
    // Flags 0x0010: wheel data
    const data = parseCyclingPowerMeasurement(
      hex('10 00 64 00 05 00 00 00 00 08'),
    );
    expect(data.wheel).toEqual({ revolutions: 5, eventTimeS: 1 });
  });
});

describe('CSC Measurement', () => {
  it('reads wheel and crank data in 1/1024 s', () => {
    const data = parseCscMeasurement(hex('03 05 00 00 00 00 04 0a 00 00 08'));
    expect(data).toEqual({
      wheel: { revolutions: 5, eventTimeS: 1 },
      crank: { revolutions: 10, eventTimeS: 2 },
    });
  });
});

describe('Heart Rate Measurement', () => {
  it('reads an 8-bit value with contact', () => {
    expect(parseHeartRateMeasurement(hex('06 8c'))).toEqual({
      bpm: 140,
      contact: true,
      rrMs: [],
    });
  });

  it('reads a 16-bit value and RR intervals', () => {
    // Flags 0x11: uint16 value, RR intervals; 1024/1024 s = 1000 ms
    expect(parseHeartRateMeasurement(hex('11 3c 00 00 04 00 02'))).toEqual({
      bpm: 60,
      contact: null,
      rrMs: [1000, 500],
    });
  });
});

describe('Crank cadence', () => {
  it('turns two crank events into rpm', () => {
    const rate = crankRate();
    rate.push({ revolutions: 10, eventTimeS: 1 }, 0);
    expect(rate.push({ revolutions: 12, eventTimeS: 2.5 }, 1) * 60).toBe(80);
  });

  it('survives counters wrapping', () => {
    const rate = crankRate();
    rate.push({ revolutions: 65535, eventTimeS: 63.5 }, 0);
    // One revolution later, the counter and the 64 s clock both wrapped
    expect(rate.push({ revolutions: 0, eventTimeS: 0.25 }, 1) * 60).toBe(80);
  });

  it('falls to zero when the cranks stop', () => {
    const rate = crankRate();
    rate.push({ revolutions: 10, eventTimeS: 1 }, 0);
    rate.push({ revolutions: 11, eventTimeS: 1.75 }, 1);
    // The sensor repeats its last event while nothing turns
    rate.push({ revolutions: 11, eventTimeS: 1.75 }, 2);
    expect(rate.current(2)).toBeGreaterThan(0);
    expect(rate.push({ revolutions: 11, eventTimeS: 1.75 }, 5)).toBe(0);
  });
});
