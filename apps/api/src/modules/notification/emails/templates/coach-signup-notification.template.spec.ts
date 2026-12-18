import { buildCoachSignupNotificationEmail } from './coach-signup-notification.template';

describe('coach signup notification email', () => {
  it('names the team, the tool, the source and the time zone, never codes', () => {
    const { text } = buildCoachSignupNotificationEmail({
      email: 'coach@example.com',
      firstName: 'Lea',
      teamSize: 'FROM_6_TO_20',
      tool: 'NOLIO',
      source: 'COACH_OR_FRIEND',
      timeZone: 'Europe/Paris',
      language: 'FR',
    });

    expect(text).toContain('Email: coach@example.com');
    expect(text).toContain('Effectif: 6 à 20 athlètes');
    expect(text).toContain('Outil actuel: Nolio');
    expect(text).toContain('Nous a connus par: Un coach ou un ami');
    expect(text).toContain('Fuseau horaire: Europe/Paris');
    expect(text).not.toMatch(/FROM_6_TO_20|NOLIO|COACH_OR_FRIEND/);
  });

  it('leaves out what the coach did not answer', () => {
    const { text } = buildCoachSignupNotificationEmail({
      email: 'coach@example.com',
      firstName: 'Lea',
      teamSize: 'OVER_20',
      language: 'EN',
    });

    expect(text).toContain('Team: Over 20 athletes');
    expect(text).not.toMatch(/Current tool|Heard of us|Time zone/);
  });
});
