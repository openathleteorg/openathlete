import { getLocale } from '@/paraglide/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatSpeed } from '@openathlete/shared';

import {
  formatNumber,
  formatPercent,
  formatSigned,
  formatTick,
} from './number-format';

vi.mock('@/paraglide/runtime', () => ({ getLocale: vi.fn(() => 'en') }));

const speak = (locale: ReturnType<typeof getLocale>) =>
  vi.mocked(getLocale).mockReturnValue(locale);

afterEach(() => speak('en'));

describe('numbers in the language of the app', () => {
  it('writes the decimal separator, also after a change of language', () => {
    expect(formatNumber(42.24, 1)).toBe('42.2');
    speak('de');
    expect(formatNumber(42.24, 1)).toBe('42,2');
    expect(formatNumber(8, 2)).toBe('8,00');
  });

  it('groups thousands with a space that stays visible', () => {
    speak('fr');
    expect(formatNumber(12345.6, 1)).toBe('12\u00a0345,6');
  });

  it('writes the percent sign as the language does', () => {
    expect(formatPercent(0.08, { decimals: 1 })).toBe('8.0%');
    speak('de');
    expect(formatPercent(0.08, { decimals: 1 })).toBe('8,0\u00a0%');
    speak('fr');
    expect(formatPercent(0.08, { decimals: 1 })).toBe('8,0\u00a0%');
  });

  it('signs a change, but not zero', () => {
    expect(formatPercent(0.05, { signed: true })).toBe('+5%');
    expect(formatPercent(-0.05, { signed: true })).toBe('-5%');
    expect(formatPercent(0, { signed: true })).toBe('0%');
  });

  it('writes no minus before a zero', () => {
    expect(formatNumber(-0.04, 1)).toBe('0.0');
    expect(formatNumber(-0.06, 1)).toBe('-0.1');
    expect(formatPercent(-0.004)).toBe('0%');
    expect(formatPercent(-0.006)).toBe('-1%');
    expect(formatTick(-0.04)).toBe('0');
  });

  it('signs a balance, except zero', () => {
    speak('fr');
    expect(formatSigned(18.2)).toBe('+18');
    expect(formatSigned(-4)).toBe('-4');
    expect(formatSigned(-0.3)).toBe('0');
  });

  it('keeps ticks short', () => {
    speak('de');
    expect(formatTick(2)).toBe('2');
    expect(formatTick(1.5)).toBe('1,5');
    expect(formatTick(1500)).toBe('1500');
    expect(formatTick(12.345, 2)).toBe('12,35');
  });
});

describe('formatSpeed', () => {
  it('takes the language of the decimal separator', () => {
    expect(formatSpeed(10, 'km/h')).toBe('36.00');
    expect(formatSpeed(10, 'km/h', 'de')).toBe('36,00');
    expect(formatSpeed(10, 'mph', 'fr')).toBe('22,37');
  });

  it('leaves paces alone', () => {
    expect(formatSpeed(1000 / 270, 'min/km', 'de')).toBe('4:30');
  });
});
