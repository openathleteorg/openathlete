import { ActivityStream, type RecordingMetadata } from '@openathlete/shared';

import type { LapTotals } from './activity-segment';

export interface FitFileSegment {
  startTimeSeconds: number;
  endTimeSeconds: number;
  orderIndex: number;
  name?: string;
  totals?: LapTotals;
}

export interface ActivityParseResult {
  stream: ActivityStream;
  /** FIT metadata from file_id and session messages. */
  fit?: {
    fileType: unknown;
    /** file_id manufacturer enum (1 = Garmin); gates Garmin-proprietary fields. */
    manufacturer?: number;
    sessions: Array<Record<string, unknown>>;
    decodeErrors: boolean;
    deviceName?: string;
    recordingMetadata?: RecordingMetadata;
  };
  segments?: FitFileSegment[];
}

export interface ActivityParser {
  /**
   * Parse an activity file buffer and return the parsed stream data
   * @param fileBuffer The file buffer to parse
   * @returns The parsed activity stream and optional segments
   */
  parse(fileBuffer: ArrayBuffer): Promise<ActivityParseResult>;

  /**
   * Check if this parser can handle the given mimetype
   * @param mimetype The mimetype to check
   * @returns true if this parser can handle the mimetype
   */
  canHandle(mimetype: string): boolean;
}
