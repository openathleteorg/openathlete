/** A coach asks an athlete to allow their AI assistant this often at most */
export const AI_ACCESS_REQUEST_EVERY_DAYS = 3;
export const AI_ACCESS_REQUEST_TOO_SOON = 'AI_ACCESS_REQUEST_TOO_SOON';

/** An athlete of the coach, and whether the coach's AI assistant may read them */
export type AthleteAiAccessDto = {
  athleteId: number;
  firstName: string;
  lastName: string;
  allowed: boolean;
  /** When the coach last asked for it */
  askedAt: Date | string | null;
};
