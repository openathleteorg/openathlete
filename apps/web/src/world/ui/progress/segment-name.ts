import { m } from '@/paraglide/messages';

import type { RouteSegment } from '../../island/segments';

/** 31.2 under a minute, 4:05.3 under an hour */
export function formatSegmentTime(ms: number, tenths = true) {
  const s = ms / 1000;
  let minutes = Math.floor(s / 60);
  let seconds = s - minutes * 60;
  const rounded = tenths ? Number(seconds.toFixed(1)) : Math.floor(seconds);
  if (rounded === 60) {
    minutes += 1;
    seconds = 0;
  }
  const text = tenths ? seconds.toFixed(1) : Math.floor(seconds).toString();
  if (minutes === 0) return text;
  return `${minutes}:${text.padStart(tenths ? 4 : 2, '0')}`;
}

/** A segment's name: a col's top is its name; else its kind and place */
export function segmentName(placed: RouteSegment) {
  const { segment } = placed;
  if (segment.summit) return segment.place;
  return segment.kind === 'sprint'
    ? m.world_segment_sprint({ place: segment.place })
    : m.world_segment_climb({ place: segment.place });
}
