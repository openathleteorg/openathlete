// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { encodeTrack } from '@openathlete/shared';

import {
  busiestBounds,
  lineWidth,
  prepareTracks,
  tracksNear,
  worldPoint,
  worldToLatLng,
} from './heatmap-layer';

/** A line east from a point, about 1.1 km */
const eastOf = (lat: number, lng: number) =>
  encodeTrack([
    [
      [lat, lng],
      [lat, lng + 0.015],
    ],
  ]);

describe('worldPoint', () => {
  it('puts 0, 0 in the middle and goes back', () => {
    expect(worldPoint(0, 0)).toEqual([0.5, 0.5]);
    const [x, y] = worldPoint(47.42, 10.98);
    const back = worldToLatLng(x, y);
    expect(back.lat).toBeCloseTo(47.42, 6);
    expect(back.lng).toBeCloseTo(10.98, 6);
  });
});

describe('tracksNear', () => {
  const tracks = prepareTracks([
    eastOf(47.5, 11),
    eastOf(47.5001, 11),
    eastOf(47.6, 11),
    '',
  ]);

  it('drops a recording without a line', () => {
    expect(tracks.map((track) => track.index)).toEqual([0, 1, 2]);
  });

  it('finds the lines a few pixels from a click, at the zoom shown', () => {
    // Zoomed in, 6 pixels are about 2.4 m: only the line 1 m away
    expect(tracksNear(tracks, 47.49999, 11.005, 18)).toEqual([0]);
    // Further out, both lines are within reach, the far one is not
    expect(tracksNear(tracks, 47.50005, 11.005, 13)).toEqual([0, 1]);
    expect(tracksNear(tracks, 47.55, 11.005, 13)).toEqual([]);
  });
});

describe('busiestBounds', () => {
  it('opens on where most recordings started, not on a trip abroad', () => {
    const tracks = prepareTracks([
      eastOf(47.5, 11),
      eastOf(47.51, 11.01),
      eastOf(-33.86, 151.2),
    ]);
    const bounds = busiestBounds(tracks)!;
    expect(bounds.getSouth()).toBeCloseTo(47.5, 4);
    expect(bounds.getNorth()).toBeCloseTo(47.51, 4);
    expect(bounds.getEast()).toBeCloseTo(11.025, 4);
    expect(busiestBounds([])).toBeNull();
  });
});

describe('lineWidth', () => {
  it('widens with the zoom', () => {
    expect(lineWidth(8)).toBeLessThan(lineWidth(12));
    expect(lineWidth(12)).toBeLessThan(lineWidth(17));
  });
});
