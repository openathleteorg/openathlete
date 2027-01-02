import { TrackKey } from './tracks';

// Temperature duplicates the weather tab: off until asked for
const DEFAULT_HIDDEN: TrackKey[] = ['temperature', 'stepLength'];

/**
 * Tracks that came after athletes had saved what they hide: a saved list
 * cannot name them, so they stay hidden until one is saved as shown.
 */
const OPT_IN_TRACKS: TrackKey[] = ['leftRightBalance', 'torque'];
const savedKey = (track: TrackKey) =>
  OPT_IN_TRACKS.includes(track) ? `shown:${track}` : track;

/** The tracks to hide, from the list saved for a sport */
export function hiddenTracks(saved: string[] = DEFAULT_HIDDEN): string[] {
  return [
    ...saved,
    ...OPT_IN_TRACKS.filter((track) => !saved.includes(savedKey(track))),
  ];
}

/** The list to save once a track is switched on or off */
export function toggleTrack(
  track: TrackKey,
  saved: string[] = DEFAULT_HIDDEN,
): string[] {
  const key = savedKey(track);
  return saved.includes(key)
    ? saved.filter((other) => other !== key)
    : [...saved, key];
}
