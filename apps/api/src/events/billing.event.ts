/** Stripe could not charge the renewal of a user's subscription */
export class PaymentFailedEvent {
  static readonly SLUG = 'billing.payment-failed';

  constructor(public readonly payload: { userId: number; invoiceId: string }) {}
}

/** A payment page expired unpaid, and Stripe gave a link that reopens it */
export class CheckoutRecoverableEvent {
  static readonly SLUG = 'billing.checkout-recoverable';

  constructor(
    public readonly payload: { userId: number; recoveryUrl: string },
  ) {}
}
