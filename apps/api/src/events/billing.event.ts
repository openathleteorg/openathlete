/** Stripe could not charge the renewal of a user's subscription */
export class PaymentFailedEvent {
  static readonly SLUG = 'billing.payment-failed';

  constructor(public readonly payload: { userId: number; invoiceId: string }) {}
}

/**
 * A coach's subscription gives rights after Stripe's word on it: athletes
 * who were waiting for room may now be linked
 */
export class CoachCapacityEvent {
  static readonly SLUG = 'billing.coach-capacity';

  constructor(public readonly payload: { userId: number }) {}
}

/** A payment page expired unpaid, and Stripe gave a link that reopens it */
export class CheckoutRecoverableEvent {
  static readonly SLUG = 'billing.checkout-recoverable';

  constructor(
    public readonly payload: { userId: number; recoveryUrl: string },
  ) {}
}
