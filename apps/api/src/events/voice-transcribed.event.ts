type VoiceTranscribedPayload = {
  userId: number;
  /** Length of the recording, as Whisper reports it */
  seconds: number;
  /** Sent to a custom endpoint, whose price is unknown: not charged */
  unpriced?: boolean;
};

/** A voice note was transcribed on the instance's key. */
export class VoiceTranscribedEvent {
  static readonly SLUG = 'ai.voice-transcribed';

  constructor(public readonly payload: VoiceTranscribedPayload) {}
}
