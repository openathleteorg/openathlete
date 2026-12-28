import { TERMS_OF_SALE_VERSION } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { SubscriptionService } from 'src/modules/subscription/services/subscription.service';

import { CustomerNoticeScheduler } from './customer-notice.scheduler';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2027-09-10T09:00:00Z');
const inDays = (days: number) => new Date(NOW.getTime() + days * DAY);

interface Sent {
  to: string;
  subject: string;
  text: string;
  kind: string;
  headers?: Record<string, string>;
}

describe('Notices owed to paying customers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let job: CustomerNoticeScheduler;
  let send: jest.Mock;
  let seq = 0;
  const billing = { billingEnabled: true };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    billing.billingEnabled = true;
    send = jest.fn().mockResolvedValue(true);
    job = new CustomerNoticeScheduler(
      prisma,
      { isEnabled: () => true, send } as never,
      {
        get: (key: string) =>
          ({
            APP_URL: 'https://app.example/',
            EMAIL_SIGNATURE: 'Tristan',
            JWT_SECRET_KEY: 'integration-secret',
          })[key],
      } as never,
      new SubscriptionService(prisma, billing as never),
      billing as never,
    );
  });

  /** A customer; `athlete` false is a coach who never made an athlete profile */
  const customer = async (
    subscription: Record<string, unknown>,
    { athlete = true, onboarded = true } = {},
  ) => {
    const user = await prisma.user.create({
      data: {
        email: `customer-${++seq}@example.com`,
        password: 'x',
        firstName: 'Ana',
        lastName: 'B',
        onboardingCompleted: onboarded,
        ...(athlete && { athlete: { create: {} } }),
      },
    });
    await prisma.subscription.create({
      data: {
        userId: user.userId,
        plan: 'SUPPORTER',
        status: 'active',
        provider: 'stripe',
        billingInterval: 'year',
        amountCents: 5000,
        currency: 'eur',
        currentPeriodStart: inDays(-325),
        currentPeriodEnd: inDays(40),
        ...subscription,
      },
    });
    return user;
  };

  const sent = () => send.mock.calls.map(([email]) => email as Sent);
  const kindsOf = async (userId: number) =>
    (
      await prisma.lifecycleEmail.findMany({
        where: { userId },
        orderBy: { lifecycleEmailId: 'asc' },
      })
    ).map((email) => `${email.kind}:${email.ref}`);

  describe('the yearly renewal', () => {
    it('is announced once, with the date, the amount and the way out', async () => {
      const user = await customer({});

      expect(await job.sendRenewalNotices(NOW)).toBe(1);
      expect(await job.sendRenewalNotices(inDays(1))).toBe(0);

      const [email] = sent();
      expect(email.to).toBe(user.email);
      expect(email.kind).toBe('lifecycle_SUPPORTER_RENEWAL_NOTICE');
      expect(email.subject).toBe(
        'votre abonnement se renouvelle le 20 octobre 2027',
      );
      expect(email.text).toMatch(
        /abonnement Supporter .* se renouvelle le 20 octobre 2027, pour un an, au prix de 50\s€/,
      );
      expect(email.text).toContain('résilier avant le 20 octobre 2027');
      // The link opens the cancellation
      expect(email.text).toContain(
        'https://app.example/dashboard/settings?tab=subscription&cancel=1',
      );
      expect(await kindsOf(user.userId)).toEqual([
        'SUPPORTER_RENEWAL_NOTICE:2027-10-20',
      ]);
    });

    it('comes again before the next renewal, a year later', async () => {
      const user = await customer({});
      await job.sendRenewalNotices(NOW);
      await prisma.subscription.update({
        where: { userId: user.userId },
        data: { currentPeriodEnd: inDays(40 + 365) },
      });
      expect(await job.sendRenewalNotices(inDays(200))).toBe(0);
      expect(await job.sendRenewalNotices(inDays(365))).toBe(1);
      expect(await kindsOf(user.userId)).toHaveLength(2);
    });

    it('reaches a coach who pays for a plan and has no athlete profile', async () => {
      await customer(
        { plan: 'COACH_PRO', amountCents: 29000 },
        { athlete: false, onboarded: false },
      );
      expect(await job.sendRenewalNotices(NOW)).toBe(1);
      expect(sent()[0].text).toMatch(/abonnement Coach Pro .* 290\s€/);
    });

    it('is owed only where a renewal is coming that we charge', async () => {
      // More than 45 days away
      await customer({ currentPeriodEnd: inDays(60) });
      // Monthly: nothing to announce a month ahead
      await customer({
        billingInterval: 'month',
        currentPeriodEnd: inDays(20),
      });
      // The stores send their own reminders
      await customer({ provider: 'apple' });
      await customer({ provider: 'google' });
      // Already set to end, or ended
      await customer({ cancelAtPeriodEnd: true });
      await customer({ status: 'canceled' });
      // A one-time payment renews nothing
      await customer({ billingInterval: 'once' });

      expect(await job.sendRenewalNotices(NOW)).toBe(0);
      expect(send).not.toHaveBeenCalled();
    });

    describe('of a club’s Club plan', () => {
      const clubPlan = async (plan: Record<string, unknown> = {}) => {
        const owner = await prisma.user.create({
          data: {
            email: `owner-${++seq}@example.com`,
            password: 'x',
            firstName: 'Léa',
            lastName: 'B',
          },
        });
        const club = await prisma.club.create({
          data: {
            name: 'Lakeside Runners',
            members: { create: { userId: owner.userId, role: 'OWNER' } },
            subscription: {
              create: {
                status: 'active',
                stripeCustomerId: 'cus_club',
                stripeSubscriptionId: `sub_club_${seq}`,
                currentPeriodEnd: inDays(40),
                ...plan,
              },
            },
          },
        });
        return { owner, clubId: club.clubId };
      };

      it('goes to its owner, once, with the club page to stop it', async () => {
        const { owner, clubId } = await clubPlan();

        expect(await job.sendClubRenewalNotices(NOW)).toBe(1);
        expect(await job.sendClubRenewalNotices(inDays(1))).toBe(0);

        const [email] = sent();
        expect(email.to).toBe(owner.email);
        expect(email.text).toMatch(
          /abonnement Club \(Lakeside Runners\) .* se renouvelle le 20 octobre 2027, pour un an, au prix de 150\s€/,
        );
        expect(email.text).toContain('depuis la page du club');
        expect(email.text).toContain(
          `https://app.example/dashboard/settings?tab=clubs&club=${clubId}&cancel=1`,
        );
        expect(await kindsOf(owner.userId)).toEqual([
          `SUPPORTER_RENEWAL_NOTICE:club-${clubId}:2027-10-20`,
        ]);
      });

      it('is not owed for a plan paid by transfer, set to end, or ended', async () => {
        await clubPlan({ stripeSubscriptionId: null });
        await clubPlan({ cancelAtPeriodEnd: true });
        await clubPlan({ status: 'canceled' });
        await clubPlan({ currentPeriodEnd: inDays(90) });
        expect(await job.sendClubRenewalNotices(NOW)).toBe(0);
      });

      describe('of an Organisation', () => {
        const organisation = (plan: Record<string, unknown>) =>
          clubPlan({
            offer: 'ORGANISATION',
            athleteLimit: 300,
            currency: 'eur',
            ...plan,
          });

        it('announces a yearly one at its tier and price, before VAT, once', async () => {
          const { clubId, owner } = await organisation({
            billing: 'yearly',
            commitmentEndsAt: inDays(40),
          });
          expect(await job.sendClubRenewalNotices(NOW)).toBe(1);
          expect(await job.sendClubRenewalNotices(inDays(1))).toBe(0);
          const [email] = sent();
          expect(email.text).toMatch(
            /abonnement Organisation \(Lakeside Runners, jusqu'à 300 athlètes\) .* se renouvelle le 20 octobre 2027, pour un an, au prix de 3\s480\s€ HT/,
          );
          expect(email.text).not.toContain('Club (');
          expect(await kindsOf(owner.userId)).toEqual([
            `SUPPORTER_RENEWAL_NOTICE:club-${clubId}:2027-10-20`,
          ]);
        });

        it('announces the end of a monthly commitment, not each month', async () => {
          await organisation({
            billing: 'monthly',
            currency: 'usd',
            // Its month renews within the notice window, its year does not
            currentPeriodEnd: inDays(20),
            commitmentEndsAt: inDays(200),
          });
          expect(await job.sendClubRenewalNotices(NOW)).toBe(0);

          expect(await job.sendClubRenewalNotices(inDays(160))).toBe(1);
          expect(await job.sendClubRenewalNotices(inDays(170))).toBe(0);
          const [email] = sent();
          expect(email.subject).toBe(
            'votre abonnement se renouvelle le 28 mars 2028',
          );
          expect(email.text).toMatch(
            /engagement de 12 mois le 28 mars 2028\. Il se renouvelle alors pour un nouvel engagement de 12 mois, au prix de 335\s\$US HT par mois/,
          );
          expect(email.text).toContain("fin de l'engagement en cours");
        });

        it('announces nothing billed without commitment, or moving to it', async () => {
          await organisation({
            billing: 'flexible',
            currentPeriodEnd: inDays(20),
            commitmentEndsAt: null,
          });
          await organisation({
            billing: 'monthly',
            commitmentEndsAt: inDays(40),
            flexibleFrom: inDays(40),
          });
          expect(await job.sendClubRenewalNotices(NOW)).toBe(0);
        });
      });

      it('comes beside the notice of the owner’s own subscription', async () => {
        const { owner } = await clubPlan();
        await prisma.subscription.create({
          data: {
            userId: owner.userId,
            plan: 'SUPPORTER',
            status: 'active',
            provider: 'stripe',
            billingInterval: 'year',
            amountCents: 5000,
            currentPeriodStart: inDays(-325),
            currentPeriodEnd: inDays(40),
          },
        });
        expect(await job.sendRenewalNotices(NOW)).toBe(1);
        expect(await job.sendClubRenewalNotices(NOW)).toBe(1);
        expect(await kindsOf(owner.userId)).toHaveLength(2);
      });
    });

    it('goes out late when it was missed, until the renewal', async () => {
      await customer({ currentPeriodEnd: inDays(8) });
      expect(await job.sendRenewalNotices(NOW)).toBe(1);
    });
  });

  describe('a renewal Stripe could not charge', () => {
    const failed = (userId: number, invoiceId = 'in_1') => ({
      payload: { userId, invoiceId },
    });

    it('is told once per invoice, whatever Stripe retries', async () => {
      const user = await customer({ status: 'past_due' });

      expect(await job.onPaymentFailed(failed(user.userId), NOW)).toBe(true);
      expect(await job.onPaymentFailed(failed(user.userId), inDays(3))).toBe(
        false,
      );

      const [email] = sent();
      expect(sent()).toHaveLength(1);
      expect(email.to).toBe(user.email);
      expect(email.kind).toBe('lifecycle_PAYMENT_FAILED');
      expect(email.subject).toBe("votre paiement n'est pas passé");
      expect(email.text).toContain(
        'https://app.example/dashboard/settings?tab=subscription',
      );
      // A service email: nothing to unsubscribe from
      expect(email.headers).toBeUndefined();
      expect(await kindsOf(user.userId)).toEqual(['PAYMENT_FAILED:in_1']);
    });

    it('is told again for the next invoice', async () => {
      const user = await customer({ status: 'past_due' });
      await job.onPaymentFailed(failed(user.userId), NOW);

      expect(
        await job.onPaymentFailed(failed(user.userId, 'in_2'), inDays(31)),
      ).toBe(true);
    });
  });

  it('tells someone on a Coach plan that their store still renews, once per renewal', async () => {
    const user = await customer({ plan: 'COACH_PRO' });
    const renews = (store: 'apple' | 'google', renewsAt = inDays(40)) => ({
      payload: { userId: user.userId, store, renewsAt },
    });

    expect(await job.onStoreStillRenews(renews('apple'), NOW)).toBe(true);
    expect(await job.onStoreStillRenews(renews('apple'), inDays(1))).toBe(
      false,
    );
    const [email] = sent();
    expect(sent()).toHaveLength(1);
    expect(email.subject).toBe('vous risquez de payer deux abonnements');
    expect(email.text).toContain('plan Coach Pro');
    expect(email.text).toContain('App Store');
    expect(email.text).toContain('20 octobre 2027');
    expect(email.text).toContain('iPhone');
    expect(email.headers).toBeUndefined();
    expect(await kindsOf(user.userId)).toEqual([
      'STORE_STILL_RENEWS:apple:2027-10-20',
    ]);

    expect(await job.onStoreStillRenews(renews('google'), NOW)).toBe(true);
    expect(sent()[1].text).toContain('Google Play');
    expect(sent()[1].text).not.toContain('prévu pour s’arrêter');

    // Set to end: going back to Supporter may be what they want
    await prisma.subscription.update({
      where: { userId: user.userId },
      data: { cancelAtPeriodEnd: true },
    });
    expect(
      await job.onStoreStillRenews(renews('apple', inDays(400)), NOW),
    ).toBe(true);
    expect(sent()[2].text).toContain('prévu pour s’arrêter');
  });

  describe('a payment page left unpaid', () => {
    const URL = 'https://buy.stripe.com/r/abc';
    const left = (userId: number) => ({
      payload: { userId, recoveryUrl: URL },
    });
    const visitor = async (consent: boolean) =>
      prisma.user.create({
        data: {
          email: `visitor-${++seq}@example.com`,
          password: 'x',
          firstName: 'Lou',
          lastName: 'B',
          emailNewsConsentAt: consent ? inDays(-10) : null,
        },
      });

    it('is recalled to who asked for news, with Stripe’s link and a way out', async () => {
      const user = await visitor(true);

      expect(await job.onCheckoutRecoverable(left(user.userId), NOW)).toBe(
        true,
      );

      const [email] = sent();
      expect(email.kind).toBe('lifecycle_CHECKOUT_RECOVERY');
      // The link as Stripe gave it, without tracking parameters
      expect(email.text).toContain(`${URL}\n`);
      expect(email.text).toContain('/emails/unsubscribe?token=');
      expect(email.headers?.['List-Unsubscribe']).toContain(
        '/emails/unsubscribe?token=',
      );
      expect(await kindsOf(user.userId)).toEqual(['CHECKOUT_RECOVERY:2027-09']);
    });

    it('is never recalled without that consent', async () => {
      const user = await visitor(false);

      expect(await job.onCheckoutRecoverable(left(user.userId), NOW)).toBe(
        false,
      );
      expect(send).not.toHaveBeenCalled();
      expect(await kindsOf(user.userId)).toEqual([]);
    });

    it('is recalled once a month at most', async () => {
      const user = await visitor(true);
      await job.onCheckoutRecoverable(left(user.userId), NOW);

      expect(
        await job.onCheckoutRecoverable(left(user.userId), inDays(2)),
      ).toBe(false);
      expect(
        await job.onCheckoutRecoverable(left(user.userId), inDays(30)),
      ).toBe(true);
    });

    it('is not recalled to who paid since', async () => {
      const user = await customer({});
      await prisma.user.update({
        where: { userId: user.userId },
        data: { emailNewsConsentAt: NOW },
      });

      expect(await job.onCheckoutRecoverable(left(user.userId), NOW)).toBe(
        false,
      );
    });
  });

  describe('new terms of sale', () => {
    const since = new Date(`${TERMS_OF_SALE_VERSION}T00:00:00Z`);
    const after = new Date(since.getTime() + 2 * DAY);
    const before = { currentPeriodStart: new Date(since.getTime() - 30 * DAY) };

    it('reach a paying coach the lifecycle sequence does not write to, once', async () => {
      const coach = await customer(
        { ...before, plan: 'COACH', currentPeriodEnd: inDays(900) },
        { athlete: false },
      );
      expect(await job.sendTermsNotices(after)).toBe(1);
      expect(await job.sendTermsNotices(after)).toBe(0);
      expect(sent()[0].kind).toBe('lifecycle_TERMS_UPDATED');
      expect(await kindsOf(coach.userId)).toEqual([
        `TERMS_UPDATED:${TERMS_OF_SALE_VERSION}`,
      ]);
    });

    it('leave to the lifecycle sequence the customers it covers, and skip the others', async () => {
      // An onboarded athlete: the sequence writes to them
      await customer({ ...before, currentPeriodEnd: inDays(900) });
      // Subscribed under the version in force
      await customer(
        { currentPeriodStart: after, currentPeriodEnd: inDays(900) },
        { athlete: false },
      );
      // No rights left
      await customer(
        { ...before, status: 'canceled', currentPeriodEnd: inDays(900) },
        { athlete: false },
      );
      // A one-time payment
      await customer(
        { ...before, billingInterval: 'once', currentPeriodEnd: inDays(900) },
        { athlete: false },
      );
      expect(await job.sendTermsNotices(after)).toBe(0);
    });

    it('wait for the day the version is dated', async () => {
      await customer(
        { ...before, currentPeriodEnd: inDays(900) },
        { athlete: false },
      );
      expect(await job.sendTermsNotices(new Date(since.getTime() - DAY))).toBe(
        0,
      );
    });
  });

  it('does nothing on an instance that sells nothing', async () => {
    await customer({});
    billing.billingEnabled = false;
    expect(await job.run(NOW)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});
