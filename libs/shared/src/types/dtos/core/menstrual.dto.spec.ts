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
  });

  it('refuses an empty day and drops repeated symptoms', () => {
    const date = '2026-02-01';
    expect(saveMenstrualDayLogDtoSchema.safeParse({ date }).success).toBe(
      false,
    );
    expect(
      saveMenstrualDayLogDtoSchema.parse({
        date,
        symptoms: [MENSTRUAL_SYMPTOM.CRAMPS, MENSTRUAL_SYMPTOM.CRAMPS],
      }),
    ).toEqual({ date, flow: null, symptoms: [MENSTRUAL_SYMPTOM.CRAMPS] });
    expect(
      saveMenstrualDayLogDtoSchema.safeParse({
        date,
        flow: MENSTRUAL_FLOW.LIGHT,
      }).success,
    ).toBe(true);
  });

  it('refuses a range that ends before it starts', () => {
    const accepts = (range: object) =>
      menstrualRangeDtoSchema.safeParse(range).success;
    expect(accepts({})).toBe(true);
    expect(accepts({ from: '2026-02-01' })).toBe(true);
    expect(accepts({ from: '2026-02-02', to: '2026-02-01' })).toBe(false);
  });
});
