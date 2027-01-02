import { describe, expect, it } from 'vitest';

import {
  ACTIVITY_LAYOUT_SECTIONS,
  readActivityLayout,
} from './activity-layout.dto';

describe('readActivityLayout', () => {
  it('is the default order when nothing, or nothing readable, is stored', () => {
    for (const value of [undefined, null, [], 'map', { map: 1 }, [1, 2]]) {
      expect(readActivityLayout(value)).toEqual([...ACTIVITY_LAYOUT_SECTIONS]);
    }
  });

  it('keeps the stored order', () => {
    const order = [...ACTIVITY_LAYOUT_SECTIONS].reverse();
    expect(readActivityLayout(order)).toEqual(order);
  });

  it('ignores unknown and repeated sections', () => {
    const rest = ACTIVITY_LAYOUT_SECTIONS.filter((s) => s !== 'comments');
    expect(
      readActivityLayout(['comments', 'fromTheFuture', ...rest, 'comments']),
    ).toEqual(['comments', ...rest]);
  });

  it('puts a section added since after the one it follows by default', () => {
    const stored = [
      'comments',
      ...ACTIVITY_LAYOUT_SECTIONS.filter(
        (s) => s !== 'comments' && s !== 'laps',
      ),
    ];
    const order = readActivityLayout(stored);
    expect(order[0]).toBe('comments');
    expect(order[order.indexOf('charts') + 1]).toBe('laps');
    expect(order).toHaveLength(ACTIVITY_LAYOUT_SECTIONS.length);
  });

  it('finds the default place of any section added since', () => {
    ACTIVITY_LAYOUT_SECTIONS.forEach((added, index) => {
      const stored = ACTIVITY_LAYOUT_SECTIONS.filter((s) => s !== added);
      expect(readActivityLayout(stored).indexOf(added)).toBe(index);
    });
  });
});
