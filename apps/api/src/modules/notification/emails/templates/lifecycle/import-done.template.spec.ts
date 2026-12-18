import { buildImportDoneEmail } from './import-done.template';

const email = (
  heartRate: Parameters<typeof buildImportDoneEmail>[0]['heartRate'],
) =>
  buildImportDoneEmail({
    language: 'FR',
    signature: 'Tristan',
    footer: { kind: 'account' } as never,
    provider: 'Strava',
    total: 84,
    firstActivityAt: new Date('2025-03-02T00:00:00Z'),
    lastFourWeeks: { count: 9, distance: 82_000, movingTime: 30_000 },
    nextRace: null,
    calendarUrl: 'https://app.example/dashboard/calendar',
    heartRate,
  });

describe('import done email', () => {
  it('proposes the max heart rate the sessions show, to confirm in the app', () => {
    const { text } = email({
      hrMax: 187,
      sessions: 84,
      url: 'https://app.example/dashboard',
    });
    expect(text).toContain(
      "D'après 84 séances avec fréquence cardiaque, elle est autour de 187 bpm.",
    );
    expect(text).toContain('Confirmer ma FC max');
    expect(text).toContain('https://app.example/dashboard');
  });

  it('says nothing of it to an athlete who has one', () => {
    expect(email(null).text).not.toContain('bpm');
  });
});
