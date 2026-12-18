type FtpChangedPayload = {
  athleteId: number;
};

/**
 * An athlete's cycling or running FTP was set, changed or removed: POWER_TSS
 * is scored against the FTP valid on each activity's date, so every entry is
 * computed again. Mirrors HeartRateProfileChangedEvent on the power side.
 */
export class FtpChangedEvent {
  static readonly SLUG = 'athlete.ftp-changed';

  constructor(public readonly payload: FtpChangedPayload) {}
}
