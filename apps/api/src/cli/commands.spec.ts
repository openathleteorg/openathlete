import { CliDeps, USAGE, runCommand } from './commands';

function setup(users = [{ userId: 7, email: 'ana@example.com' }]) {
  const deps = {
    prisma: {
      providerAccount: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { providerAccountId: 3 },
            { providerAccountId: 5 },
          ]),
      },
      subscription: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
        update: jest.fn(),
      },
      club: { findUnique: jest.fn().mockResolvedValue(null) },
      clubSubscription: { upsert: jest.fn(), delete: jest.fn() },
      migrationImport: {
        update: jest.fn(),
        findMany: jest.fn().mockResolvedValue([
          {
            migrationImportId: 6,
            source: 'TRAININGPEAKS',
            status: 'NEEDS_REVIEW',
            files: [{ key: 'migration/6/0' }],
            credentials: null,
            athleteId: null,
            user: { athlete: { athleteId: 41 } },
          },
          {
            migrationImportId: 13,
            source: 'GARMIN',
            status: 'DONE',
            files: [{ key: 'migration/13/0' }],
            credentials: null,
            athleteId: 7,
            user: { athlete: null },
          },
          {
            migrationImportId: 2,
            source: 'FILES',
            status: 'DONE',
            files: [],
            credentials: null,
          },
          {
            migrationImportId: 1,
            source: 'INTERVALS_ICU',
            status: 'UNDONE',
            files: [],
            credentials: null,
          },
        ]),
      },
      user: {
        findFirst: jest.fn().mockResolvedValue(users[0] ?? null),
        findMany: jest.fn().mockResolvedValue(
          users.map((user) => ({
            ...user,
            firstName: 'Ana',
            lastName: 'Lopez',
            roles: ['ATHLETE'],
            createdAt: new Date('2026-10-01T10:00:00Z'),
          })),
        ),
      },
    },
    tokens: {
      createToken: jest.fn().mockResolvedValue({ token: 'tok-123' }),
    },
    accountDeletion: { deleteAccount: jest.fn() },
    resendContacts: {
      isEnabled: jest.fn(),
      syncAll: jest.fn(),
      sync: jest.fn().mockResolvedValue(true),
      remove: jest.fn().mockResolvedValue(true),
    },
    setStripeCustomerEmail: jest.fn(),
    streams: {
      count: jest.fn().mockResolvedValue({ column: 3, table: 2, bucket: 1 }),
      emptyColumn: jest
        .fn()
        .mockResolvedValue({ moved: 2, changed: 1, failed: 0 }),
      check: jest.fn().mockResolvedValue({ read: 5, faults: ['b: k gone'] }),
    },
    appUrl: 'https://train.example.org/',
    campaignPreview: jest
      .fn()
      .mockResolvedValue(['Banner: shown (running)', 'Letter by email: ...']),
    queueFullImports: jest.fn(),
    queueMigrationAnalyses: jest.fn(),
    readInput: jest.fn().mockResolvedValue(''),
    migrationCode: jest.fn().mockResolvedValue('BIENVENUE-ABC234'),
  } as unknown as CliDeps;
  const lines: string[] = [];
  const run = (...args: string[]) =>
    runCommand(args, deps, (line) => lines.push(line));
  return { deps, lines, run };
}

describe('admin commands', () => {
  it('lists the accounts', async () => {
    const { lines, run } = setup();
    expect(await run('list-users')).toBe(0);
    expect(lines).toEqual([
      '7\tana@example.com\tAna Lopez\tATHLETE\t2026-10-01',
      '1 account',
    ]);
  });

  it('prints a password reset link for the account', async () => {
    const { deps, lines, run } = setup();
    expect(await run('reset-password', 'Ana@Example.com')).toBe(0);
    expect(deps.prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: { equals: 'ana@example.com', mode: 'insensitive' } },
      }),
    );
    expect(lines[1]).toBe(
      'https://train.example.org/auth/password-reset?token=tok-123',
    );
  });

  describe('change-email', () => {
    function changeSetup({
      taken = null as { userId: number } | null,
      customer = null as string | null,
      clubCustomer = null as string | null,
      consent = null as Date | null,
    } = {}) {
      const base = setup();
      const prisma = {
        user: {
          findFirst: jest
            .fn()
            .mockImplementation(({ where }) =>
              Promise.resolve(
                where.userId ? taken : { userId: 7, email: 'ana@example.com' },
              ),
            ),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            emailNewsConsentAt: consent,
            subscription: customer ? { stripeCustomerId: customer } : null,
            clubMemberships: clubCustomer
              ? [{ club: { subscription: { stripeCustomerId: clubCustomer } } }]
              : [],
          }),
          update: jest.fn(),
        },
        athleteInvitation: { updateMany: jest.fn() },
        coachInvitation: { updateMany: jest.fn() },
        clubInvitation: { updateMany: jest.fn() },
        token: { deleteMany: jest.fn() },
        $transaction: jest.fn().mockResolvedValue([]),
      };
      Object.assign(base.deps.prisma, prisma);
      jest.mocked(base.deps.resendContacts.isEnabled).mockReturnValue(true);
      return { ...base, prisma };
    }

    it('says what it would do, and changes nothing without --yes', async () => {
      const { deps, lines, prisma, run } = changeSetup({
        customer: 'cus_1',
        consent: new Date(),
      });
      expect(await run('change-email', 'ana@example.com', 'ana@new.org')).toBe(
        1,
      );
      expect(lines).toEqual([
        'This moves user 7 from ana@example.com to ana@new.org, with their open invitations, 1 Stripe customer, their Resend contact. Add --yes to confirm.',
      ]);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(deps.setStripeCustomerEmail).not.toHaveBeenCalled();
      expect(deps.resendContacts.remove).not.toHaveBeenCalled();
    });

    it('moves the same account, in lower case, and its open invitations', async () => {
      const { deps, lines, prisma, run } = changeSetup();
      expect(
        await run('change-email', 'Ana@Example.com', 'Ana@New.org', '--yes'),
      ).toBe(0);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { userId: 7 },
        data: { email: 'ana@new.org', emailVerifiedAt: null },
      });
      for (const { updateMany } of [
        prisma.athleteInvitation,
        prisma.coachInvitation,
        prisma.clubInvitation,
      ]) {
        expect(updateMany).toHaveBeenCalledWith(
          expect.objectContaining({ data: { email: 'ana@new.org' } }),
        );
      }
      expect(prisma.token.deleteMany).toHaveBeenCalledWith({
        where: { userId: 7, type: 'PASSWORD_RESET' },
      });
      // No Stripe customer, no consent to the news: neither is touched
      expect(deps.setStripeCustomerEmail).not.toHaveBeenCalled();
      expect(deps.resendContacts.sync).not.toHaveBeenCalled();
      expect(lines.at(-1)).toContain('sign in again with ana@new.org');
    });

    it('updates the Stripe customers and the Resend contact', async () => {
      const { deps, run } = changeSetup({
        customer: 'cus_1',
        clubCustomer: 'cus_club',
        consent: new Date(),
      });
      expect(
        await run('change-email', 'ana@example.com', 'ana@new.org', '--yes'),
      ).toBe(0);
      expect(jest.mocked(deps.setStripeCustomerEmail).mock.calls).toEqual([
        ['cus_1', 'ana@new.org'],
        ['cus_club', 'ana@new.org'],
      ]);
      expect(deps.resendContacts.remove).toHaveBeenCalledWith(
        'ana@example.com',
      );
      expect(deps.resendContacts.sync).toHaveBeenCalledWith(7);
    });

    it('keeps the change when Stripe and Resend fail, and says so', async () => {
      const { deps, lines, prisma, run } = changeSetup({
        customer: 'cus_1',
        consent: new Date(),
      });
      jest
        .mocked(deps.setStripeCustomerEmail)
        .mockRejectedValue(new Error('Stripe down'));
      jest.mocked(deps.resendContacts.remove).mockResolvedValue(false);
      expect(
        await run('change-email', 'ana@example.com', 'ana@new.org', '--yes'),
      ).toBe(1);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(lines[0]).toBe('User 7 moved from ana@example.com to ana@new.org');
      expect(lines[1]).toContain('cus_1 NOT updated');
      expect(lines[1]).toContain('Stripe down');
      expect(lines[2]).toContain('delete ana@example.com there');
      expect(lines.at(-1)).toContain('sign in again');
    });

    it('refuses the address of another account, a wrong one or the same one', async () => {
      const { lines, prisma, run } = changeSetup({ taken: { userId: 9 } });
      const change = (to: string) =>
        run('change-email', 'ana@example.com', to, '--yes');
      expect(await change('Bob@Example.com')).toBe(1);
      expect(prisma.user.findFirst).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            email: { equals: 'bob@example.com', mode: 'insensitive' },
            userId: { not: 7 },
          },
        }),
      );
      expect(await change('not-an-email')).toBe(1);
      expect(await change('ANA@example.com')).toBe(1);
      expect(await run('change-email', 'ana@example.com', '--yes')).toBe(1);
      expect(lines).toEqual([
        'bob@example.com is the address of another account (user 9)',
        'not-an-email is not an email address',
        'ana@example.com already is the address of this account',
        USAGE,
      ]);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  it('deletes an account only once confirmed', async () => {
    const { deps, lines, run } = setup();
    expect(await run('delete-user', 'ana@example.com')).toBe(1);
    expect(deps.accountDeletion.deleteAccount).not.toHaveBeenCalled();
    expect(lines[0]).toContain('--yes');

    expect(await run('delete-user', 'ana@example.com', '--yes')).toBe(0);
    expect(deps.accountDeletion.deleteAccount).toHaveBeenCalledWith(7);
  });

  it('deletes the accounts of the emails read from the input', async () => {
    const { deps, lines, run } = setup([
      { userId: 7, email: 'ana@example.com' },
      { userId: 9, email: 'bob@example.com' },
    ]);
    jest
      .mocked(deps.readInput)
      .mockResolvedValue(
        'Ana@Example.com\nbob@example.com\n\nghost@example.com\n',
      );
    jest.mocked(deps.prisma.user.findMany).mockResolvedValue([
      { userId: 7, email: 'ana@example.com' },
      { userId: 9, email: 'bob@example.com' },
    ] as never);

    expect(await run('delete-users')).toBe(1);
    expect(deps.accountDeletion.deleteAccount).not.toHaveBeenCalled();
    expect(lines[0]).toBe(
      'This deletes 2 accounts and all their data for good (1 email matches no account). Add --yes to confirm.',
    );
    expect(deps.prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          email: {
            in: ['ana@example.com', 'bob@example.com', 'ghost@example.com'],
          },
        },
      }),
    );

    expect(await run('delete-users', '--yes')).toBe(0);
    expect(deps.accountDeletion.deleteAccount).toHaveBeenCalledWith(7);
    expect(deps.accountDeletion.deleteAccount).toHaveBeenCalledWith(9);
    expect(lines.at(-1)).toBe('Deleted 2 accounts, 1 email matched no account');
  });

  it('keeps deleting when one account fails, and says so', async () => {
    const { deps, lines, run } = setup();
    jest
      .mocked(deps.readInput)
      .mockResolvedValue('ana@example.com\nbob@example.com');
    jest.mocked(deps.prisma.user.findMany).mockResolvedValue([
      { userId: 7, email: 'ana@example.com' },
      { userId: 9, email: 'bob@example.com' },
    ] as never);
    jest
      .mocked(deps.accountDeletion.deleteAccount)
      .mockRejectedValueOnce(new Error('locked'));

    expect(await run('delete-users', '--yes')).toBe(1);
    expect(deps.accountDeletion.deleteAccount).toHaveBeenCalledTimes(2);
    expect(lines).toContain('Could not delete user 7: locked');
    expect(lines.at(-1)).toBe('Deleted 1 account, 1 failed');
  });

  it('refuses an empty input', async () => {
    const { lines, run } = setup();
    expect(await run('delete-users', '--yes')).toBe(1);
    expect(lines).toEqual(['No email on the standard input']);
  });

  it('says when no account has the email', async () => {
    const { lines, run } = setup([]);
    expect(await run('reset-password', 'nobody@example.com')).toBe(1);
    expect(lines).toEqual(['No account with the email nobody@example.com']);
  });

  it('explains its usage', async () => {
    const { lines, run } = setup();
    expect(await run('help')).toBe(0);
    expect(await run('unknown')).toBe(1);
    expect(lines).toEqual([USAGE, USAGE]);
  });

  it('queues a Garmin backfill for every connected account', async () => {
    const { deps, lines, run } = setup();
    expect(await run('garmin-backfill')).toBe(0);
    expect(deps.prisma.providerAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          provider: 'GARMIN',
          status: 'active',
          importActivitiesEnabled: true,
        },
      }),
    );
    expect(deps.queueFullImports).toHaveBeenCalledWith([3, 5]);
    expect(lines).toEqual(['Backfill queued for 2 Garmin accounts']);
  });

  it('refuses to sync Resend contacts without configuration', async () => {
    const { deps, lines, run } = setup();
    jest.mocked(deps.resendContacts.isEnabled).mockReturnValue(false);
    expect(await run('sync-resend-contacts')).toBe(1);
    expect(deps.resendContacts.syncAll).not.toHaveBeenCalled();
    expect(lines).toEqual([
      'Set RESEND_API_KEY and RESEND_NEWS_SEGMENT_ID first',
    ]);
  });

  it('syncs Resend contacts and prints the summary', async () => {
    const { deps, lines, run } = setup();
    jest.mocked(deps.resendContacts.isEnabled).mockReturnValue(true);
    jest
      .mocked(deps.resendContacts.syncAll)
      .mockResolvedValue({ total: 46, synced: 46, failed: 0 });
    expect(await run('sync-resend-contacts')).toBe(0);
    expect(lines).toEqual(['46 of 46 contacts synced']);
  });

  it('exits with 1 when some contacts fail to sync', async () => {
    const { deps, lines, run } = setup();
    jest.mocked(deps.resendContacts.isEnabled).mockReturnValue(true);
    jest
      .mocked(deps.resendContacts.syncAll)
      .mockResolvedValue({ total: 46, synced: 44, failed: 2 });
    expect(await run('sync-resend-contacts')).toBe(1);
    expect(lines).toEqual([
      '44 of 46 contacts synced, 2 failed (see the logs)',
    ]);
  });

  it('previews the support campaign for an account, and changes nothing', async () => {
    const { deps, lines, run } = setup();

    expect(await run('campaign-preview', 'Ana@Example.com')).toBe(0);
    expect(deps.campaignPreview).toHaveBeenCalledWith(7);
    expect(lines).toEqual([
      'ana@example.com',
      'Banner: shown (running)',
      'Letter by email: ...',
    ]);
    // Asked twice, the same answer
    expect(await run('campaign-preview', 'ana@example.com')).toBe(0);
    expect(lines.slice(3)).toEqual(lines.slice(0, 3));
  });

  it('needs an account to preview the campaign for', async () => {
    const { deps, lines, run } = setup([]);

    expect(await run('campaign-preview', 'nobody@example.com')).toBe(1);
    expect(lines).toEqual(['No account with the email nobody@example.com']);
    expect(deps.campaignPreview).not.toHaveBeenCalled();
  });

  describe('grant-offer and revoke-offer', () => {
    const mocks = (deps: CliDeps) =>
      deps.prisma as unknown as {
        subscription: Record<'findUnique' | 'upsert' | 'update', jest.Mock>;
        club: { findUnique: jest.Mock };
        clubSubscription: Record<'upsert' | 'delete', jest.Mock>;
      };
    const club = (over: object = {}) => ({
      clubId: 12,
      name: 'AC Lyon',
      subscription: null,
      members: [{ userId: 7 }],
      ...over,
    });

    it('says what it would do, and does nothing without --yes', async () => {
      const { deps, lines, run } = setup();
      expect(
        await run(
          'grant-offer',
          'ana@example.com',
          'COACH_PRO',
          '--until',
          '2027-06-30',
        ),
      ).toBe(1);
      expect(lines).toEqual([
        'This gives ana@example.com Coach Pro until 2027-06-30, without payment. Add --yes to confirm.',
      ]);
      expect(mocks(deps).subscription.upsert).not.toHaveBeenCalled();
    });

    it('gives Coach Pro until the end of the day, and again changes nothing more', async () => {
      const { deps, lines, run } = setup();
      const args = [
        'grant-offer',
        'ana@example.com',
        'coach_pro',
        '--until',
        '2027-06-30',
        '--yes',
      ];
      expect(await run(...args)).toBe(0);
      expect(await run(...args)).toBe(0);
      const { upsert } = mocks(deps).subscription;
      expect(upsert).toHaveBeenCalledTimes(2);
      expect(upsert.mock.calls[0][0]).toMatchObject({
        where: { userId: 7 },
        update: {
          plan: 'COACH_PRO',
          status: 'active',
          provider: null,
          currentPeriodEnd: new Date('2027-06-30T23:59:59.999Z'),
        },
      });
      expect(upsert.mock.calls[1][0]).toEqual(upsert.mock.calls[0][0]);
      expect(lines.at(-1)).toBe(
        'ana@example.com has Coach Pro until 2027-06-30',
      );
    });

    it('leaves a subscription a store bills alone', async () => {
      const { deps, lines, run } = setup();
      mocks(deps).subscription.findUnique.mockResolvedValue({
        plan: 'SUPPORTER',
        provider: 'stripe',
        status: 'active',
      });
      expect(
        await run(
          'grant-offer',
          'ana@example.com',
          'COACH_PRO',
          '--until',
          '2027-06-30',
          '--yes',
        ),
      ).toBe(1);
      expect(lines).toEqual([
        'ana@example.com has a SUPPORTER subscription billed by stripe: nothing granted',
      ]);
      expect(await run('revoke-offer', 'ana@example.com', '--yes')).toBe(1);
      expect(mocks(deps).subscription.upsert).not.toHaveBeenCalled();
      expect(mocks(deps).subscription.update).not.toHaveBeenCalled();
    });

    it('asks for a real day and a known offer', async () => {
      const { lines, run } = setup();
      expect(
        await run(
          'grant-offer',
          'ana@example.com',
          'COACH_PRO',
          '--until',
          'june',
          '--yes',
        ),
      ).toBe(1);
      expect(
        await run(
          'grant-offer',
          'ana@example.com',
          'SUPPORTER',
          '--until',
          '2027-06-30',
          '--yes',
        ),
      ).toBe(1);
      expect(
        await run('grant-offer', 'ana@example.com', 'COACH_PRO', '--yes'),
      ).toBe(1);
      expect(lines).toEqual([USAGE, USAGE, USAGE]);
    });

    it('gives the Club plan to a club the account owns', async () => {
      const { deps, lines, run } = setup();
      mocks(deps).club.findUnique.mockResolvedValue(club());
      expect(
        await run(
          'grant-offer',
          'ana@example.com',
          'CLUB',
          '--club',
          '12',
          '--until',
          '2027-08-31',
          '--yes',
        ),
      ).toBe(0);
      expect(mocks(deps).clubSubscription.upsert).toHaveBeenCalledWith({
        where: { clubId: 12 },
        create: {
          clubId: 12,
          status: 'active',
          currentPeriodEnd: new Date('2027-08-31T23:59:59.999Z'),
        },
        update: {
          status: 'active',
          currentPeriodEnd: new Date('2027-08-31T23:59:59.999Z'),
        },
      });
      expect(lines).toEqual([
        'AC Lyon (club 12) has the Club plan until 2027-08-31',
      ]);
    });

    it('refuses a club the account does not own, or one Stripe bills', async () => {
      const { deps, lines, run } = setup();
      const grant = () =>
        run(
          'grant-offer',
          'ana@example.com',
          'CLUB',
          '--club',
          '12',
          '--until',
          '2027-08-31',
          '--yes',
        );
      mocks(deps).club.findUnique.mockResolvedValue(club({ members: [] }));
      expect(await grant()).toBe(1);
      mocks(deps).club.findUnique.mockResolvedValue(
        club({ subscription: { stripeSubscriptionId: 'sub_1' } }),
      );
      expect(await grant()).toBe(1);
      mocks(deps).club.findUnique.mockResolvedValue(null);
      expect(await grant()).toBe(1);
      expect(lines).toEqual([
        'ana@example.com does not own AC Lyon (club 12)',
        'AC Lyon pays for the Club plan through Stripe: nothing to grant',
        'No club 12',
      ]);
      expect(mocks(deps).clubSubscription.upsert).not.toHaveBeenCalled();
    });

    it('takes back what was granted, and nothing twice', async () => {
      const { deps, lines, run } = setup();
      const prisma = mocks(deps);
      prisma.subscription.findUnique.mockResolvedValue({
        plan: 'COACH_PRO',
        provider: null,
      });
      expect(await run('revoke-offer', 'ana@example.com')).toBe(1);
      expect(prisma.subscription.update).not.toHaveBeenCalled();
      expect(await run('revoke-offer', 'ana@example.com', '--yes')).toBe(0);
      expect(prisma.subscription.update).toHaveBeenCalledWith({
        where: { userId: 7 },
        data: { plan: 'FREE', status: 'active', currentPeriodEnd: null },
      });
      prisma.subscription.findUnique.mockResolvedValue({
        plan: 'FREE',
        provider: null,
      });
      expect(await run('revoke-offer', 'ana@example.com', '--yes')).toBe(0);
      expect(prisma.subscription.update).toHaveBeenCalledTimes(1);

      prisma.club.findUnique.mockResolvedValue(
        club({ subscription: { stripeSubscriptionId: null } }),
      );
      expect(
        await run('revoke-offer', 'ana@example.com', '--club', '12', '--yes'),
      ).toBe(0);
      expect(prisma.clubSubscription.delete).toHaveBeenCalledWith({
        where: { clubId: 12 },
      });
      prisma.club.findUnique.mockResolvedValue(club());
      expect(
        await run('revoke-offer', 'ana@example.com', '--club', '12', '--yes'),
      ).toBe(0);
      expect(prisma.clubSubscription.delete).toHaveBeenCalledTimes(1);
      expect(lines.at(-1)).toBe('AC Lyon has no Club plan: nothing to revoke');
    });
  });

  describe('migration-code', () => {
    it('says what it would do, then makes a personal code for the account', async () => {
      const { deps, lines, run } = setup();
      expect(await run('migration-code', 'ana@example.com')).toBe(1);
      expect(lines.at(-1)).toContain('Add --yes to confirm');
      expect(deps.migrationCode).not.toHaveBeenCalled();

      expect(await run('migration-code', 'ana@example.com', '--yes')).toBe(0);
      expect(deps.migrationCode).toHaveBeenCalledWith({
        userId: 7,
        email: 'ana@example.com',
      });
      expect(lines).toContain('Code for ana@example.com: BIENVENUE-ABC234');
    });

    it('makes nothing for an unknown account', async () => {
      const { deps, run } = setup([]);
      expect(await run('migration-code', 'nobody@example.com', '--yes')).toBe(
        1,
      );
      expect(deps.migrationCode).not.toHaveBeenCalled();
    });

    it('says so on an instance without billing', async () => {
      const { deps, lines, run } = setup();
      jest.mocked(deps.migrationCode).mockResolvedValueOnce(null);
      expect(await run('migration-code', 'ana@example.com', '--yes')).toBe(1);
      expect(lines.at(-1)).toContain('Billing is not configured');
    });
  });

  describe('migration-analyze', () => {
    it('queues the imports whose files are kept, after a confirmation', async () => {
      const { deps, lines, run } = setup();
      expect(await run('migration-analyze', '6', '13', '2', '1', '99')).toBe(1);
      expect(deps.queueMigrationAnalyses).not.toHaveBeenCalled();
      expect(lines.slice(0, 5)).toEqual([
        '6\tTRAININGPEAKS\tNEEDS_REVIEW\tok',
        '13\tGARMIN\tDONE\tok',
        '2\tFILES\tDONE\tskipped: its files are deleted',
        '1\tINTERVALS_ICU\tUNDONE\tskipped: undone by its owner',
        '99\t-\t-\tskipped: no such import',
      ]);

      expect(
        await run('migration-analyze', '6', '13', '2', '--import', '--yes'),
      ).toBe(0);
      expect(deps.queueMigrationAnalyses).toHaveBeenCalledWith([6, 13], true);
    });

    it("sends a library import to its uploader's calendar", async () => {
      const { deps, run } = setup();
      expect(
        await run('migration-analyze', '6', '13', '--to-owner', '--yes'),
      ).toBe(0);
      // 13 already has a calendar: only 6 moves
      expect(deps.prisma.migrationImport.update).toHaveBeenCalledTimes(1);
      expect(deps.prisma.migrationImport.update).toHaveBeenCalledWith({
        where: { migrationImportId: 6 },
        data: { athleteId: 41 },
      });
      expect(deps.queueMigrationAnalyses).toHaveBeenCalledWith([6, 13], false);
    });

    it('refuses what is not an id', async () => {
      const { deps, run } = setup();
      expect(await run('migration-analyze', 'six', '--yes')).toBe(1);
      expect(deps.queueMigrationAnalyses).not.toHaveBeenCalled();
    });
  });

  it('moves recordings only with a limit and --yes', async () => {
    const { deps, lines, run } = setup();
    expect(await run('streams', 'status')).toBe(0);
    expect(await run('streams', 'pack', '--yes')).toBe(1);
    expect(await run('streams', 'pack', '--limit', '100')).toBe(1);
    expect(deps.streams.emptyColumn).not.toHaveBeenCalled();
    expect(await run('streams', 'pack', '--limit', '100', '--yes')).toBe(0);
    expect(deps.streams.emptyColumn).toHaveBeenCalledWith({ limit: 100 });
    expect(lines.at(-1)).toBe('2 moved, 1 changed meanwhile, 0 failed');
    expect(await run('streams', 'check', '--limit', '5')).toBe(1);
    expect(lines.slice(-2)).toEqual([
      'b: k gone',
      '5 recordings read, 1 faults',
    ]);
  });
});
