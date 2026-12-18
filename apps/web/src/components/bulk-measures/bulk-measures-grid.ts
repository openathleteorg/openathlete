import {
  METRIC_TYPE,
  UnitSystem,
  customMetricTemplate,
  isMetricValueAllowed,
  metricFromDisplay,
  metricProfile,
  parseCustomMetricKey,
} from '@openathlete/shared';

/** What a coach measures by hand on a squad; devices fill the rest */
export const BULK_METRIC_TYPES = [
  METRIC_TYPE.WEIGHT,
  METRIC_TYPE.HR_REST,
  METRIC_TYPE.HRV_LAST_NIGHT_AVG,
  METRIC_TYPE.SLEEP_DURATION,
  METRIC_TYPE.BODY_FAT,
  METRIC_TYPE.VMA,
  METRIC_TYPE.FTP_CYCLING,
] as const;

export type CellCheck =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  /** A value to save, in storage units; `unusual` when past the bounds */
  | { kind: 'value'; value: number; unusual: boolean };

/** "57,5" or "57.5": whichever separator the coach's keyboard types */
export function parseDecimal(text: string): number | null {
  const trimmed = text.trim().replace(/\s/g, '');
  if (!/^-?\d+([.,]\d+)?$/.test(trimmed)) return null;
  return Number(trimmed.replace(',', '.'));
}

/**
 * Reads a cell as the coach typed it, in their units, and says whether it
 * can be saved and whether it looks like a typing slip.
 */
export function checkCell(
  key: string,
  text: string,
  unitSystem: UnitSystem,
  template?: string | null,
): CellCheck {
  if (!text.trim()) return { kind: 'empty' };
  const typed = parseDecimal(text);
  if (typed === null) return { kind: 'invalid' };
  if (parseCustomMetricKey(key) !== null) {
    const bounds = customMetricTemplate(template);
    return {
      kind: 'value',
      value: typed,
      unusual: !!bounds && (typed < bounds.min || typed > bounds.max),
    };
  }
  const type = key as METRIC_TYPE;
  const value = metricFromDisplay(type, typed, unitSystem);
  if (!isMetricValueAllowed(type, value)) return { kind: 'invalid' };
  const profile = metricProfile(type);
  return {
    kind: 'value',
    value,
    unusual:
      !!profile &&
      (value < profile.plausibleMin || value > profile.plausibleMax),
  };
}

/** Rows of a spreadsheet copy: tabs between cells, a line per row */
export function parsePaste(text: string): string[][] {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .filter((line, index, lines) => line !== '' || index < lines.length - 1)
    .map((line) => line.split('\t'));
}
