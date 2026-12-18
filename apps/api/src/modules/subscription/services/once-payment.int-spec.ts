import Stripe from 'stripe';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { SubscriptionService } from './subscription.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-12T10:00:00Z');

describe('One-time Supporter payments (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: SubscriptionService;
  let userId: number;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const stripe = {
      billingEnabled: true,
      intervalOfPrice: () => null,
      getCustomer: async () => ({ metadata: { userId: String(userId) } }),
    };
    service = new SubscriptionService(prisma, stripe as never);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", subscription, supporter_payment RESTART IDENTITY CASCADE',
    );
    const user = await prisma.user.create({
      data: {
        email: 'once@example.com',
        password: 'x',
        firstName: 'A',
        lastName: 'B',
      },
    });
    userId = user.userId;
  });

  const payment = (
    session: string,
    overrides: Record<string, unknown> = {},
  ) => ({
    userId,
    customerId: 'cus_1',
    checkoutSessionId: session,
    paymentIntentId: `pi_${session}`,
    amountCents: 5000,
    currency: 'eur',
    months: 12,
    termsOfSaleVersion: '2026-12-12',
    termsAcceptedAt: NOW,
    ...overrides,
  });

  it('gives twelve months of Supporter to a free account', async () => {
    const { subscription, added } = await service.addOncePayment(
      payment('cs_1'),
      NOW,
    );

    expect(added).toBe(true);
    expect(subscription).toMatchObject({
      plan: 'SUPPORTER',
      provider: 'stripe',
      billingInterval: 'once',
      status: 'active',
      amountCents: 5000,
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: null,
      cancelAtPeriodEnd: false,
      currentPeriodStart: NOW,
      currentPeriodEnd: new Date('2027-12-12T10:00:00Z'),
    });
    expect(service.entitlements(subscription, NOW).supporterPerks).toBe(true);
    await expect(prisma.supporterPayment.findMany()).resolves.toEqual([
      expect.objectContaining({
        userId,
        stripeCheckoutSessionId: 'cs_1',
        stripePaymentIntentId: 'pi_cs_1',
        months: 12,
        termsOfSaleVersion: '2026-12-12',
        refundedAt: null,
      }),
    ]);
  });

  it('counts a session once, however many times Stripe tells of it', async () => {
    await service.addOncePayment(payment('cs_1'), NOW);
    const again = await service.addOncePayment(
      payment('cs_1'),
      new Date(NOW.getTime() + DAY),
    );

    expect(again.added).toBe(false);
    expect(again.subscription.currentPeriodEnd).toEqual(
      new Date('2027-12-12T10:00:00Z'),
    );
    await expect(prisma.supporterPayment.count()).resolves.toBe(1);
  });

  it('counts two sessions arriving together once each, one after the other', async () => {
    const [first, second] = await Promise.all([
      service.addOncePayment(payment('cs_1'), NOW),
      service.addOncePayment(payment('cs_2'), NOW),
    ]);

    expect(first.added && second.added).toBe(true);
    const row = await prisma.subscription.findUniqueOrThrow({
      where: { userId },
    });
    expect(row.currentPeriodEnd).toEqual(new Date('2028-12-12T10:00:00Z'));
  });

  it('adds the months to what is left of a payment still running', async () => {
    await service.addOncePayment(payment('cs_1'), NOW);
    const later = new Date('2027-11-30T08:00:00Z');
    const { subscription } = await service.addOncePayment(
      payment('cs_2'),
      later,
    );

    expect(subscription.currentPeriodStart).toEqual(NOW);
    expect(subscription.currentPeriodEnd).toEqual(
      new Date('2028-12-12T10:00:00Z'),
    );
  });

  it('starts from the day of the payment once the previous one has ended', async () => {
    await service.addOncePayment(payment('cs_1'), NOW);
    const later = new Date('2028-03-01T08:00:00Z');
    const { subscription } = await service.addOncePayment(
      payment('cs_2'),
      later,
    );

    expect(subscription.currentPeriodStart).toEqual(later);
    expect(subscription.currentPeriodEnd).toEqual(
      new Date('2029-03-01T08:00:00Z'),
    );
  });

  it('stops giving rights when its months end, before any job says so', async () => {
    const { subscription } = await service.addOncePayment(payment('cs_1'), NOW);
    const after = new Date('2027-12-12T10:00:01Z');

    expect(subscription.status).toBe('active');
    expect(service.isEntitled(subscription, after)).toBe(false);
    expect(service.entitlements(subscription, after).supporterPerks).toBe(
      false,
    );
    await expect(service.countSupporters(NOW)).resolves.toBe(1);
    await expect(service.countSupporters(after)).resolves.toBe(0);
  });

  it('ends the payments that ran out, each once, and no other row', async () => {
    await service.addOncePayment(payment('cs_1'), NOW);
    const other = await prisma.user.create({
      data: {
        email: 'yearly@example.com',
        password: 'x',
        firstName: 'A',
        lastName: 'B',
        subscription: {
          create: {
            plan: 'SUPPORTER',
            provider: 'stripe',
            status: 'active',
            billingInterval: 'year',
            stripeSubscriptionId: 'sub_1',
            // Late renewal: Stripe decides for a subscription, not this job
            currentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
          },
        },
      },
    });
    const after = new Date('2027-12-13T00:00:00Z');

    await expect(service.expireOncePayments(NOW)).resolves.toEqual([]);
    const ended = await service.expireOncePayments(after);
    expect(ended.map((row) => row.userId)).toEqual([userId]);
    await expect(service.expireOncePayments(after)).resolves.toEqual([]);

    const rows = await prisma.subscription.findMany({
      orderBy: { userId: 'asc' },
    });
    expect(rows.map((row) => [row.userId, row.status])).toEqual([
      [userId, 'canceled'],
      [other.userId, 'active'],
    ]);
  });

  it('never replaces a running subscription, and keeps the payment on record', async () => {
    await prisma.subscription.create({
      data: {
        userId,
        plan: 'SUPPORTER',
        provider: 'stripe',
        status: 'active',
        billingInterval: 'year',
        amountCents: 8000,
        stripeSubscriptionId: 'sub_1',
        isFounder: true,
      },
    });

    const { subscription, added } = await service.addOncePayment(
      payment('cs_1'),
      NOW,
    );

    expect(added).toBe(false);
    expect(subscription).toMatchObject({
      billingInterval: 'year',
      amountCents: 8000,
      stripeSubscriptionId: 'sub_1',
      isFounder: true,
    });
    await expect(prisma.supporterPayment.count()).resolves.toBe(1);
  });

  it('never replaces rights granted by hand either', async () => {
    await prisma.subscription.create({
      data: { userId, plan: 'SUPPORTER', status: 'active' },
    });

    const { subscription, added } = await service.addOncePayment(
      payment('cs_1'),
      NOW,
    );

    expect(added).toBe(false);
    expect(subscription.billingInterval).toBeNull();
    expect(subscription.currentPeriodEnd).toBeNull();
  });

  it('takes over a subscription that has ended', async () => {
    await prisma.subscription.create({
      data: {
        userId,
        plan: 'SUPPORTER',
        provider: 'stripe',
        status: 'canceled',
        billingInterval: 'month',
        stripeSubscriptionId: 'sub_old',
        stripeCustomerId: 'cus_1',
      },
    });

    const { subscription, added } = await service.addOncePayment(
      payment('cs_1'),
      NOW,
    );

    expect(added).toBe(true);
    expect(subscription).toMatchObject({
      billingInterval: 'once',
      status: 'active',
      stripeSubscriptionId: null,
    });
  });

  it('is not undone by the old subscription ending, heard of late', async () => {
    await service.addOncePayment(payment('cs_1'), new Date());
    const ended = {
      id: 'sub_old',
      customer: 'cus_1',
      status: 'canceled',
      cancel_at_period_end: false,
      items: { data: [] },
    } as unknown as Stripe.Subscription;

    const row = await service.saveStripeSubscription(userId, 'cus_1', ended);

    expect(row).toMatchObject({
      billingInterval: 'once',
      status: 'active',
      stripeSubscriptionId: null,
    });
  });

  const stripeSub = (id: string, status: string) =>
    ({
      id,
      customer: 'cus_1',
      status,
      cancel_at_period_end: false,
      items: { data: [] },
    }) as unknown as Stripe.Subscription;

  it('keeps a new subscription when the one it replaced ends', async () => {
    // The card failed on the first, the user subscribed again
    await service.saveStripeSubscription(
      userId,
      'cus_1',
      stripeSub('sub_old', 'past_due'),
    );
    await service.saveStripeSubscription(
      userId,
      'cus_1',
      stripeSub('sub_new', 'active'),
    );

    for (const status of ['past_due', 'canceled']) {
      const row = await service.updateSubscriptionFromWebhook(
        stripeSub('sub_old', status),
      );
      expect(row).toMatchObject({
        status: 'active',
        stripeSubscriptionId: 'sub_new',
      });
    }
  });

  it('follows the user to a new subscription once the old one ended', async () => {
    await service.saveStripeSubscription(
      userId,
      'cus_1',
      stripeSub('sub_old', 'canceled'),
    );

    const row = await service.saveStripeSubscription(
      userId,
      'cus_1',
      stripeSub('sub_new', 'active'),
    );

    expect(row).toMatchObject({
      status: 'active',
      stripeSubscriptionId: 'sub_new',
    });
  });

  describe('refunded in full', () => {
    it('ends the support it gave', async () => {
      await service.addOncePayment(payment('cs_1'), NOW);
      const at = new Date('2026-12-20T10:00:00Z');

      const refunded = await service.refundOncePayment('pi_cs_1', at);

      expect(refunded?.ended).toBe(true);
      expect(refunded?.subscription).toMatchObject({
        status: 'canceled',
        currentPeriodEnd: at,
      });
      await expect(
        prisma.supporterPayment.findUniqueOrThrow({
          where: { stripeCheckoutSessionId: 'cs_1' },
        }),
      ).resolves.toMatchObject({ refundedAt: at });
    });

    it('takes back its own months only, of two payments', async () => {
      await service.addOncePayment(payment('cs_1'), NOW);
      await service.addOncePayment(payment('cs_2'), NOW);

      const refunded = await service.refundOncePayment(
        'pi_cs_2',
        new Date('2026-12-20T10:00:00Z'),
      );

      expect(refunded?.ended).toBe(false);
      expect(refunded?.subscription).toMatchObject({
        status: 'active',
        currentPeriodEnd: new Date('2027-12-12T10:00:00Z'),
      });
    });

    it('counts once, and ignores payments that are not ours', async () => {
      await service.addOncePayment(payment('cs_1'), NOW);
      await service.addOncePayment(payment('cs_2'), NOW);
      const at = new Date('2026-12-20T10:00:00Z');

      await service.refundOncePayment('pi_cs_2', at);
      await expect(
        service.refundOncePayment('pi_cs_2', at),
      ).resolves.toBeNull();
      await expect(
        service.refundOncePayment('pi_unknown', at),
      ).resolves.toBeNull();

      const row = await prisma.subscription.findUniqueOrThrow({
        where: { userId },
      });
      expect(row.currentPeriodEnd).toEqual(new Date('2027-12-12T10:00:00Z'));
    });

    it('leaves alone a subscription taken since', async () => {
      await service.addOncePayment(payment('cs_1'), NOW);
      await prisma.subscription.update({
        where: { userId },
        data: {
          billingInterval: 'year',
          stripeSubscriptionId: 'sub_new',
          currentPeriodEnd: new Date('2028-06-01T00:00:00Z'),
        },
      });

      const refunded = await service.refundOncePayment(
        'pi_cs_1',
        new Date('2027-06-02T00:00:00Z'),
      );

      expect(refunded?.ended).toBe(false);
      expect(refunded?.subscription).toMatchObject({
        status: 'active',
        billingInterval: 'year',
        currentPeriodEnd: new Date('2028-06-01T00:00:00Z'),
      });
    });
  });
});
