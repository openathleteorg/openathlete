import { describe, expect, it } from 'vitest';

import { MENSTRUAL_FLOW, MENSTRUAL_SYMPTOM } from '../../misc';
import {
  createMenstrualPeriodDtoSchema,
  menstrualRangeDtoSchema,
  saveMenstrualDayLogDtoSchema,
} from './menstrual.dto';

describe('menstrual DTOs', () => {
  it('refuses a day that does not exist', () => {
    const accepts = (startDate: string) =>
      createMenstrualPeriodDtoSchema.safeParse({ startDate }).success;
    expect(accepts('2026-02-28')).toBe(true);
    expect(accepts('2026-02-30')).toBe(false);
    expect(accepts('2026-13-01')).toBe(false);
    expect(accepts('2026-02-28T10:00:00Z')).toBe(false);
    expect(accepts('0026-02-28')).toBe(false);
  });

  describe('day log', () => {
    const date = '2026-02-01';
    const accepts = (log: object) =>
      saveMenstrualDayLogDtoSchema.safeParse({ date, ...log }).success;
    const cramps = (severity: number) => ({
      symptom: MENSTRUAL_SYMPTOM.CRAMPS,
      severity,
    });

    it('refuses a day that says nothing', () => {
      expect(accepts({})).toBe(false);
      expect(accepts({ flow: null, symptoms: [] })).toBe(false);
      expect(accepts({ flow: MENSTRUAL_FLOW.LIGHT })).toBe(true);
    });

    it('takes "nothing" as an answer, apart from no answer', () => {
      expect(
        saveMenstrualDayLogDtoSchema.parse({ date, flow: MENSTRUAL_FLOW.NONE }),
      ).toEqual({ date, flow: MENSTRUAL_FLOW.NONE, symptoms: [] });
      expect(
        saveMenstrualDayLogDtoSchema.parse({ date, symptoms: [cramps(0)] }),
      ).toEqual({ date, flow: null, symptoms: [cramps(0)] });
    });

    it('takes a whole severity from 0 to 3, once per symptom', () => {
      for (const severity of [0, 1, 2, 3]) {
        expect(accepts({ symptoms: [cramps(severity)] })).toBe(true);
      }
      for (const severity of [-1, 4, 1.5]) {
        expect(accepts({ symptoms: [cramps(severity)] })).toBe(false);
      }
      expect(
        accepts({ symptoms: [{ symptom: MENSTRUAL_SYMPTOM.CRAMPS }] }),
      ).toBe(false);
      expect(accepts({ symptoms: [cramps(0), cramps(2)] })).toBe(false);
    });
  });

  it('refuses a range that ends before it starts', () => {
    const accepts = (range: object) =>
      menstrualRangeDtoSchema.safeParse(range).success;
    expect(accepts({})).toBe(true);
    expect(accepts({ from: '2026-02-01' })).toBe(true);
    expect(accepts({ from: '2026-02-02', to: '2026-02-01' })).toBe(false);
  });
});
