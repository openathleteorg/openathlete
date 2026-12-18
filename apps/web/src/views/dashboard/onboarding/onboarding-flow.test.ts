import { describe, expect, it } from 'vitest';

import { SPORT_TYPE } from '@openathlete/shared';

import {
  EMPTY_ANSWERS,
  INITIAL_PROGRESS,
  nextStep,
  onboardingPath,
  parseProgress,
  startCoachedAthlete,
  toCompleteOnboardingDto,
} from './onboarding-flow';

const noCoach = { hasCoach: false };

describe('onboardingPath', () => {
  it('asks a new user their role first', () => {
    expect(onboardingPath(EMPTY_ANSWERS, noCoach)).toEqual([
      'role',
      'source',
      'done',
    ]);
  });

  it('takes an athlete through sports, goal, device and time', () => {
    expect(
      onboardingPath({ ...EMPTY_ANSWERS, role: 'ATHLETE' }, noCoach),
    ).toEqual(['role', 'sports', 'goal', 'connect', 'hours', 'source', 'done']);
  });

  it('asks for the coach only to those who follow one', () => {
    const answers = {
      ...EMPTY_ANSWERS,
      role: 'ATHLETE' as const,
      goal: 'FOLLOW_COACH' as const,
    };
    expect(onboardingPath(answers, noCoach)).toContain('invite-coach');
    expect(onboardingPath(answers, { hasCoach: true })).not.toContain(
      'invite-coach',
    );
  });

  it('does not ask how they heard of us those a member invited', () => {
    expect(
      onboardingPath(EMPTY_ANSWERS, { hasCoach: false, referred: true }),
    ).not.toContain('source');
  });

  describe('a coach who came for help with the move', () => {
    const helped = {
      ...EMPTY_ANSWERS,
      role: 'COACH' as const,
      wantsHelp: true,
    };

    it('goes from their team and tool straight to the help form', () => {
      for (const teamSize of [null, 'STARTING', 'OVER_20'] as const) {
        expect(onboardingPath({ ...helped, teamSize }, noCoach)).toEqual([
          'role',
          'team',
          'current-tool',
          'migration-help',
          'source',
          'done',
        ]);
      }
    });

    it('saves the tool they named, whatever the size of their team', () => {
      expect(
        toCompleteOnboardingDto({
          ...helped,
          teamSize: 'FROM_1_TO_5',
          currentTool: 'NOLIO',
        }),
      ).toMatchObject({ roles: ['COACH'], coachCurrentTool: 'NOLIO' });
    });

    it('forgets it when they turn out to be an athlete', () => {
      expect(
        onboardingPath({ ...helped, role: 'ATHLETE' }, noCoach),
      ).not.toContain('migration-help');
    });
  });

  describe('a coach with a team', () => {
    const coach = {
      ...EMPTY_ANSWERS,
      role: 'COACH' as const,
      teamSize: 'OVER_20' as const,
    };

    it('asks their tool and how they begin, before the invitation', () => {
      expect(onboardingPath(coach, noCoach)).toEqual([
        'role',
        'team',
        'current-tool',
        'start',
        'invite-athletes',
        'source',
        'done',
      ]);
      expect(
        onboardingPath({ ...coach, teamSize: 'FROM_1_TO_5' }, noCoach),
      ).toEqual(['role', 'team', 'invite-athletes', 'source', 'done']);
    });

    it('gets to paste their list however they begin', () => {
      for (const start of ['TRIAL', 'IMPORT'] as const) {
        expect(onboardingPath({ ...coach, start }, noCoach)).toContain(
          'invite-athletes',
        );
      }
      expect(onboardingPath({ ...coach, start: 'WITH_TEAM' }, noCoach)).toEqual(
        [
          'role',
          'team',
          'current-tool',
          'start',
          'migration-help',
          'invite-athletes',
          'source',
          'done',
        ],
      );
    });

    it('saves the tool, and invites the list of one who imports', () => {
      expect(
        toCompleteOnboardingDto({
          ...coach,
          currentTool: 'NOLIO',
          start: 'IMPORT',
          athleteEmails: ['ana@example.com'],
        }),
      ).toEqual({
        roles: ['COACH'],
        coachTeamSize: 'OVER_20',
        coachCurrentTool: 'NOLIO',
        athleteEmails: ['ana@example.com'],
      });
    });

    it('forgets the answers once the team turns out small', () => {
      const small = {
        ...coach,
        teamSize: 'FROM_1_TO_5' as const,
        currentTool: 'NOLIO' as const,
        start: 'IMPORT' as const,
        athleteEmails: ['ana@example.com'],
      };
      expect(toCompleteOnboardingDto(small)).toEqual({
        roles: ['COACH'],
        coachTeamSize: 'FROM_1_TO_5',
        athleteEmails: ['ana@example.com'],
      });
    });
  });

  it('takes a coach who also trains through both parts', () => {
    expect(onboardingPath({ ...EMPTY_ANSWERS, role: 'BOTH' }, noCoach)).toEqual(
      [
        'role',
        'team',
        'invite-athletes',
        'sports',
        'goal',
        'connect',
        'hours',
        'source',
        'done',
      ],
    );
  });
});

describe('nextStep', () => {
  it('goes to the first screen of the chosen role', () => {
    expect(nextStep('role', { ...EMPTY_ANSWERS, role: 'COACH' }, noCoach)).toBe(
      'team',
    );
  });

  it('stays on the last screen', () => {
    expect(nextStep('done', EMPTY_ANSWERS, noCoach)).toBe('done');
  });

  it('restarts from the role when the step no longer applies', () => {
    expect(
      nextStep('hours', { ...EMPTY_ANSWERS, role: 'COACH' }, noCoach),
    ).toBe('role');
  });
});

describe('toCompleteOnboardingDto', () => {
  it('sends the athlete profile and the target race', () => {
    expect(
      toCompleteOnboardingDto(
        {
          ...EMPTY_ANSWERS,
          role: 'ATHLETE',
          sports: [SPORT_TYPE.RUNNING],
          goal: 'RACE',
          raceDistance: 'MARATHON',
          raceDate: '2027-04-11',
          hours: 'FROM_3_TO_6',
          source: 'REDDIT',
        },
        { raceName: 'Marathon' },
      ),
    ).toEqual({
      roles: ['ATHLETE'],
      acquisitionSource: 'REDDIT',
      practicedSports: ['RUNNING'],
      trainingGoal: 'RACE',
      weeklyTrainingHours: 'FROM_3_TO_6',
      targetRace: {
        distance: 'MARATHON',
        date: '2027-04-11',
        name: 'Marathon',
      },
    });
  });

  it('leaves out a race without a date', () => {
    const dto = toCompleteOnboardingDto({
      ...EMPTY_ANSWERS,
      role: 'ATHLETE',
      goal: 'RACE',
      raceDistance: '10K',
    });
    expect(dto).not.toHaveProperty('targetRace');
  });

  it('leaves out athlete answers kept from a role the user changed', () => {
    expect(
      toCompleteOnboardingDto({
        ...EMPTY_ANSWERS,
        role: 'COACH',
        sports: [SPORT_TYPE.CYCLING],
        teamSize: 'FROM_6_TO_20',
        athleteEmails: ['ana@example.com', 'not an email', ''],
      }),
    ).toEqual({
      roles: ['COACH'],
      coachTeamSize: 'FROM_6_TO_20',
      athleteEmails: ['ana@example.com'],
    });
  });

  it('invites the coach of an athlete who follows one', () => {
    expect(
      toCompleteOnboardingDto({
        ...EMPTY_ANSWERS,
        role: 'ATHLETE',
        goal: 'FOLLOW_COACH',
        coachEmail: ' coach@example.com ',
      }),
    ).toMatchObject({ coachEmail: 'coach@example.com' });
  });
});

describe('parseProgress', () => {
  it('starts afresh without a save or with a broken one', () => {
    expect(parseProgress(null)).toBe(INITIAL_PROGRESS);
    expect(parseProgress('{not json')).toBe(INITIAL_PROGRESS);
    expect(parseProgress('"text"')).toBe(INITIAL_PROGRESS);
  });

  it('fills answers added since the save', () => {
    const progress = parseProgress(
      JSON.stringify({
        answers: { role: 'ATHLETE' },
        step: 'connect',
        history: ['role'],
      }),
    );
    expect(progress.step).toBe('connect');
    expect(progress.answers).toEqual({ ...EMPTY_ANSWERS, role: 'ATHLETE' });
  });
});

describe('startCoachedAthlete', () => {
  const invited = { hasCoach: true };

  it('takes someone a coach invited straight to their sports, the role one step back', () => {
    expect(startCoachedAthlete(INITIAL_PROGRESS, invited)).toMatchObject({
      answers: { role: 'ATHLETE' },
      step: 'sports',
      history: ['role'],
    });
  });

  it('asks an invited athlete for their sports and their watch only', () => {
    const { answers } = startCoachedAthlete(INITIAL_PROGRESS, invited);
    expect(onboardingPath(answers, invited)).toEqual([
      'role',
      'sports',
      'connect',
      'done',
    ]);
    expect(toCompleteOnboardingDto(answers)).toMatchObject({
      trainingGoal: 'FOLLOW_COACH',
      acquisitionSource: 'COACH_OR_FRIEND',
    });
    // A coach invited by another coach keeps the whole path
    expect(onboardingPath({ ...answers, role: 'BOTH' }, invited)).toContain(
      'goal',
    );
  });

  it('leaves everyone else, and whoever came back to the role, where they are', () => {
    expect(startCoachedAthlete(INITIAL_PROGRESS, { hasCoach: false })).toBe(
      INITIAL_PROGRESS,
    );
    const back = {
      ...INITIAL_PROGRESS,
      answers: { ...EMPTY_ANSWERS, role: 'ATHLETE' as const },
    };
    expect(startCoachedAthlete(back, invited)).toBe(back);
    const helped = {
      ...INITIAL_PROGRESS,
      answers: { ...EMPTY_ANSWERS, wantsHelp: true },
    };
    expect(startCoachedAthlete(helped, invited)).toBe(helped);
  });
});
