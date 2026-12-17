import { ActivityStream } from '@openathlete/shared';

export interface FitFileSegment {
  startTimeSeconds: number;
  endTimeSeconds: number;
  orderIndex: number;
  name?: string;
}

export interface ActivityParseResult {
  stream: ActivityStream;
  /** FIT metadata from file_id and session messages. */
  fit?: {
    fileType: unknown;
    sessions: Array<Record<string, unknown>>;
    /**
     * Session messages from a targeted second-pass decode
     * (`includeUnknownData: true`), preserving Garmin-proprietary fields
     * (nutrition 177/178/179/196, etc.) that the primary `sessions` strips.
     * Empty when the second pass fails or the file has no sessions.
     */
    sessionsExtended?: Array<Record<string, unknown>>;
    decodeErrors: boolean;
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
