import { describe, expect, it } from 'vitest';

import { decodeTrack, encodeTrack, simplifyTrack } from './heatmap';

describe('encodeTrack', () => {
  it("matches Google's example", () => {
    // https://developers.google.com/maps/documentation/utilities/polylinealgorithm
    const track = encodeTrack([
      [
        [38.5, -120.2],
        [40.7, -120.95],
        [43.252, -126.453],
      ],
    ]);
    expect(track).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  });

  it('decodes what it encodes, line by line', () => {
    const lines: [number, number][][] = [
      [
        [47.42111, 10.98534],
        [47.42301, 10.98911],
      ],
      [
        [-33.85678, 151.21529],
        [-33.85601, 151.2],
        [-33.8, 151.1],
      ],
    ];
    expect(decodeTrack(encodeTrack(lines))).toEqual(lines);
    expect(decodeTrack('')).toEqual([]);
  });
});

describe('simplifyTrack', () => {
  // About 1.1 m per 0.00001° of latitude
  const straight = Array.from({ length: 101 }, (_, i): [number, number] => [
    47 + i * 0.0001,
    11,
  ]);

  it('keeps the ends of a straight line only', () => {
    expect(simplifyTrack(straight)).toEqual([[straight[0], straight[100]]]);
  });

  it('keeps a corner', () => {
    const corner = [
      ...straight,
      ...Array.from({ length: 50 }, (_, i): [number, number] => [
        47.01,
        11 + (i + 1) * 0.0001,
      ]),
    ];
    const [line] = simplifyTrack(corner);
    expect(line).toHaveLength(3);
    expect(line[1]).toEqual([47.01, 11]);
  });

  it('starts a new line after a long gap and skips samples without a position', () => {
    const lines = simplifyTrack([
      [47, 11],
      null,
      [47.001, 11],
      // About 11 km further north
      [47.1, 11],
      [47.101, 11],
      [47.2, 11],
    ]);
    expect(lines).toEqual([
      [
        [47, 11],
        [47.001, 11],
      ],
      [
        [47.1, 11],
        [47.101, 11],
      ],
    ]);
  });
});
