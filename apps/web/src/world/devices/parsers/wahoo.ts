import { ByteReader, ByteWriter, clamp } from '../bytes';

/**
 * Wahoo's trainer control, from before KICKRs spoke FTMS (firmware before
 * 2020): one characteristic inside Cycling Power takes the commands and
 * answers them. Power and cadence come through Cycling Power itself.
 * Wahoo never published it; these op codes are the ones GoldenCheetah and
 * other open apps have used for years.
 */
export const WAHOO_OP = {
  UNLOCK: 0x20,
  ERG: 0x42,
  SIM: 0x43,
  SIM_GRADE: 0x46,
  SIM_WIND_SPEED: 0x47,
} as const;

/** The trainer ignores commands until it hears this */
export const wahooUnlock = () => Uint8Array.from([WAHOO_OP.UNLOCK, 0xee, 0xfc]);

export function wahooErg(watts: number): Uint8Array {
  return new ByteWriter()
    .uint8(WAHOO_OP.ERG)
    .uint16(Math.round(clamp(watts, 0, 4000)))
    .build();
}

/**
 * Switches to simulation: rider and bike in 0.01 kg, rolling resistance in
 * 10⁻⁴, air in 10⁻³ kg/m. Wahoo's air coefficient is Cd·A·ρ, as FE-C's:
 * twice the ½·ρ·Cd·A FTMS sends.
 */
export function wahooSim(
  massKg: number,
  crr: number,
  windResistanceKgM: number,
): Uint8Array {
  return new ByteWriter()
    .uint8(WAHOO_OP.SIM)
    .uint16(Math.round(clamp(massKg, 20, 300) * 100))
    .uint16(Math.round(clamp(crr, 0, 0.1) * 10000))
    .uint16(Math.round(clamp(windResistanceKgM * 2, 0, 10) * 1000))
    .build();
}

/** Grade as a fraction from −1 to 1, mapped onto 0…65535 */
export function wahooGrade(gradePercent: number): Uint8Array {
  const value = Math.round((clamp(gradePercent, -100, 100) / 100 + 1) * 32768);
  return new ByteWriter()
    .uint8(WAHOO_OP.SIM_GRADE)
    .uint16(Math.min(65535, value))
    .build();
}

/** m/s offset by 32.768, in 0.001 */
export function wahooWindSpeed(ms: number): Uint8Array {
  return new ByteWriter()
    .uint8(WAHOO_OP.SIM_WIND_SPEED)
    .uint16(Math.round((clamp(ms, -32, 32) + 32.768) * 1000))
    .build();
}

/** Answers: 0x01, the op code answered, then whatever it adds */
export function parseWahooResponse(
  data: DataView | Uint8Array,
): { op: number; success: boolean } | null {
  const reader = new ByteReader(data);
  if (!reader.has(2)) return null;
  const status = reader.uint8();
  return { success: status === 0x01, op: reader.uint8() };
}
