import { ActivitySegmentType } from '@openathlete/database';

import { ActivityParseResult } from './activity-parser.interface';
import { calculateSegmentMetrics, toSegmentColumns } from './activity-segment';
import {
  compressActivityStream,
  omitMisalignedChannels,
} from './activity-stream';

export function buildFitActivityDetails(parsed: ActivityParseResult) {
  const { stream } = parsed;
  if (
    stream.time &&
    (!stream.time.every(Number.isFinite) ||
      stream.time.some(
        (value, index, values) =>
          value < 0 || (index > 0 && value < values[index - 1]),
      ))
  )
    throw new Error('Invalid FIT timeline');
  const incomplete = omitMisalignedChannels(stream);
  const segments = (parsed.segments ?? [])
    .filter((lap) => lap.endTimeSeconds > lap.startTimeSeconds)
    .map((lap, index) => {
      const metrics = calculateSegmentMetrics(
        stream,
        lap.startTimeSeconds,
        lap.endTimeSeconds,
        lap.totals,
      );
      return {
        segmentType: ActivitySegmentType.LAP,
        name: lap.name ?? 'Lap ' + (index + 1),
        orderIndex: index,
        startTimeSeconds: Math.round(lap.startTimeSeconds),
        endTimeSeconds: Math.round(lap.endTimeSeconds),
        ...toSegmentColumns(metrics),
      };
    });
  return { stream: compressActivityStream(stream), segments, incomplete };
}
