import { describe, expect, it } from 'vitest';

import { hiddenTracks, toggleTrack } from './hidden-tracks';

describe('hiddenTracks', () => {
  it('starts with left/right balance hidden', () => {
    expect(hiddenTracks()).toContain('leftRightBalance');
  });

  it('hides it from athletes who saved their tracks before it existed', () => {
    expect(hiddenTracks(['altitude'])).toEqual([
      'altitude',
      'leftRightBalance',
      'torque',
    ]);
    expect(hiddenTracks([])).toEqual(['leftRightBalance', 'torque']);
  });
});

describe('toggleTrack', () => {
  it('shows left/right balance, then hides it again', () => {
    const shown = toggleTrack('leftRightBalance', ['altitude']);
    expect(hiddenTracks(shown)).not.toContain('leftRightBalance');
    expect(hiddenTracks(shown)).toContain('altitude');
    expect(toggleTrack('leftRightBalance', shown)).toEqual(['altitude']);
  });

  it('hides and shows the other tracks by their name', () => {
    expect(toggleTrack('altitude', [])).toEqual(['altitude']);
    expect(toggleTrack('altitude', ['altitude'])).toEqual([]);
    expect(toggleTrack('temperature')).toEqual(['stepLength']);
  });
});
