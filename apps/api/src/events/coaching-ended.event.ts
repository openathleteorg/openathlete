type CoachingEndedPayload = {
  pairs: { userId: number; athleteId: number }[];
};

/**
 * These coaches no longer coach these athletes at all: what they still
 * receive live about them has to stop. Emitted once the change is saved.
 */
export class CoachingEndedEvent {
  static readonly SLUG = 'coaching.ended';

  constructor(public readonly payload: CoachingEndedPayload) {}
}
