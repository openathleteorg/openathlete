import { describe, expect, it } from 'vitest';

import { powerZone } from './zones';

describe('powerZone', () => {
  it('follows the Coggan levels', () => {
    const ftp = 250;
    expect(powerZone(0, ftp)).toBe(1);
    expect(powerZone(137, ftp)).toBe(1); // 54.8 %
    expect(powerZone(140, ftp)).toBe(2); // 56 %
    expect(powerZone(190, ftp)).toBe(3); // 76 %
    expect(powerZone(250, ftp)).toBe(4); // FTP
    expect(powerZone(265, ftp)).toBe(5); // 106 %
    expect(powerZone(303, ftp)).toBe(6); // 121 %
    expect(powerZone(378, ftp)).toBe(7); // 151 %
    expect(powerZone(1200, ftp)).toBe(7);
  });
});
