import { describe, expect, it } from 'vitest';

import { postureFor } from './world-rider';

const kmh = (v: number) => v / 3.6;

describe('postureFor', () => {
  it('rides the hoods at an easy pace on the flat', () => {
    expect(postureFor(85, kmh(28), 0.005, 'hoods')).toBe('hoods');
  });

  it('stands on a steep pitch at a grinding cadence, sits on a steady climb', () => {
    expect(postureFor(65, kmh(11), 0.1, 'hoods')).toBe('climb');
    expect(postureFor(85, kmh(14), 0.05, 'hoods')).toBe('tops');
  });

  it('tucks on the drops going down or fast on the flat', () => {
    expect(postureFor(0, kmh(50), -0.06, 'hoods')).toBe('aero');
    expect(postureFor(90, kmh(40), 0.0, 'hoods')).toBe('aero');
  });

  it('sprints flat out on the flat', () => {
    expect(postureFor(115, kmh(48), 0.0, 'aero')).toBe('sprint');
  });

  it('keeps a posture a little past the threshold that brought it', () => {
    expect(postureFor(70, kmh(11), 0.07, 'climb')).toBe('climb');
    expect(postureFor(70, kmh(11), 0.07, 'hoods')).toBe('tops');
  });
});
