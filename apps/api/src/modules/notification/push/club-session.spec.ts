import { Language } from 'src/common/constants/languages.constant';

import { clubSessionSkippedNotification } from './club-session';

describe('club session skipped push', () => {
  it('names the session and who it skipped, in every language', () => {
    for (const language of Object.values(Language)) {
      const { title, body } = clubSessionSkippedNotification(language, {
        club: 'Club',
        titles: ['Track'],
        names: ['Ben B'],
      });
      expect(title).toBe('Club');
      expect(body).toContain('Track');
      expect(body).toContain('Ben B');
    }
  });

  it('counts the members past the first three', () => {
    expect(
      clubSessionSkippedNotification(Language.EN, {
        club: 'Club',
        titles: ['Track'],
        names: ['A', 'B', 'C', 'D', 'E'],
      }).body,
    ).toBe(
      '"Track" was not sent to A, B, C +2: they lack a zone or metric it uses.',
    );
  });

  it('counts the sessions when there are several', () => {
    for (const language of Object.values(Language)) {
      const { body } = clubSessionSkippedNotification(language, {
        club: 'Club',
        titles: ['Track', 'Hills'],
        names: ['Ben B'],
      });
      expect(body).toContain('2');
      expect(body).not.toContain('Track');
      expect(body).toContain('Ben B');
    }
  });
});
