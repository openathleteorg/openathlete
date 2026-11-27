import { sign, verify } from 'jsonwebtoken';
import { readFileSync } from 'node:fs';

import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const PUBLISHER_API =
  'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
/** Certificates of the keys Google signs its OIDC tokens with, by key id */
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v1/certs';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/**
 * A subscription purchase as the Android Publisher API returns it
 * (purchases.subscriptionsv2.get): only what is read here.
 */
export interface GoogleSubscriptionPurchase {
  subscriptionState?: string;
  /** RFC 3339 */
  startTime?: string;
  /** Deprecated by Google for the line item's latestSuccessfulOrderId */
  latestOrderId?: string;
  /** The token this purchase replaces: a change of plan, a resubscription */
  linkedPurchaseToken?: string;
  acknowledgementState?: string;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  /** Present on a purchase made by a license tester */
  testPurchase?: Record<string, never>;
  lineItems?: {
    productId?: string;
    /** RFC 3339 */
    expiryTime?: string;
    /** Order of the latest payment (GPA.…) */
    latestSuccessfulOrderId?: string;
    autoRenewingPlan?: { autoRenewEnabled?: boolean };
    offerDetails?: { basePlanId?: string };
  }[];
}

/** What Google Play tells in a Real-time developer notification */
export interface GooglePlayNotification {
  packageName?: string;
  eventTimeMillis?: string;
  subscriptionNotification?: {
    notificationType?: number;
    purchaseToken?: string;
    subscriptionId?: string;
  };
  voidedPurchaseNotification?: { purchaseToken?: string; orderId?: string };
  testNotification?: { version?: string };
}

export class GooglePlayRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GooglePlayRequestError';
  }
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

/**
 * Google Play Billing, server side: reads back and acknowledges the
 * purchases the Android app reports, with the Android Publisher API, and
 * checks that a notification really comes from Google's Pub/Sub. Needs the
 * package name and a service account key (GOOGLE_PLAY_PACKAGE_NAME,
 * GOOGLE_PLAY_SERVICE_ACCOUNT_JSON); without them, Google Play purchases
 * are off.
 */
@Injectable()
export class GooglePlayService {
  private readonly logger = new Logger(GooglePlayService.name);
  private account: ServiceAccount | null | undefined;
  private accessToken: { value: string; expiresAt: number } | null = null;
  private certificates: { byKeyId: Record<string, string>; at: number } | null =
    null;

  constructor(
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
  ) {}

  get enabled(): boolean {
    return Boolean(this.packageName) && this.serviceAccount() !== null;
  }

  private get packageName(): string | undefined {
    return this.configService.get('GOOGLE_PLAY_PACKAGE_NAME') || undefined;
  }

  /** The key, given as JSON or as the path of its file; read once */
  private serviceAccount(): ServiceAccount | null {
    if (this.account !== undefined) return this.account;
    const raw = this.configService.get('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON');
    if (!raw) return (this.account = null);
    try {
      const json = raw.trim().startsWith('{') ? raw : readFileSync(raw, 'utf8');
      const parsed = JSON.parse(json) as Partial<ServiceAccount>;
      if (!parsed.client_email || !parsed.private_key) {
        throw new Error('missing client_email or private_key');
      }
      this.account = {
        client_email: parsed.client_email,
        private_key: parsed.private_key,
      };
    } catch (error) {
      // Never the value: it holds a private key
      this.logger.error(
        `Google Play purchases are off: GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is unreadable (${error instanceof Error ? error.message : 'invalid'})`,
      );
      this.account = null;
    }
    return this.account;
  }

  private requireConfigured(): {
    packageName: string;
    account: ServiceAccount;
  } {
    const account = this.serviceAccount();
    if (!this.packageName || !account) {
      throw new ServiceUnavailableException('PLAY_STORE_PURCHASES_DISABLED');
    }
    return { packageName: this.packageName, account };
  }

  /** Tests answer in place of Google */
  protected fetch(url: string, init?: RequestInit): Promise<Response> {
    return fetch(url, init);
  }

  /** An OAuth access token for the service account, kept until it expires */
  private async token(account: ServiceAccount): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (this.accessToken && this.accessToken.expiresAt - 60 > now) {
      return this.accessToken.value;
    }
    const assertion = sign(
      {
        iss: account.client_email,
        scope: PUBLISHER_SCOPE,
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600,
      },
      account.private_key,
      { algorithm: 'RS256' },
    );
    const response = await this.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    if (!response.ok) {
      throw new GooglePlayRequestError(
        response.status,
        `Google refused the service account (HTTP ${response.status})`,
      );
    }
    const body = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.accessToken = {
      value: body.access_token,
      expiresAt: now + body.expires_in,
    };
    return body.access_token;
  }

  private async publisher(path: string, method: 'GET' | 'POST') {
    const { packageName, account } = this.requireConfigured();
    const response = await this.fetch(
      `${PUBLISHER_API}/${encodeURIComponent(packageName)}/${path}`,
      {
        method,
        headers: { authorization: `Bearer ${await this.token(account)}` },
      },
    );
    if (!response.ok) {
      // The answer may echo the purchase token: its status is enough
      throw new GooglePlayRequestError(
        response.status,
        `Google Play answered HTTP ${response.status}`,
      );
    }
    return response;
  }

  /**
   * The state of a subscription purchase, read from Google. Throws
   * GooglePlayRequestError: 400, 404 or 410 for a token Google does not
   * know (any more), anything else when Google could not answer.
   */
  async getSubscription(
    purchaseToken: string,
  ): Promise<GoogleSubscriptionPurchase> {
    const response = await this.publisher(
      `purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`,
      'GET',
    );
    return (await response.json()) as GoogleSubscriptionPurchase;
  }

  /**
   * Tells Google the purchase was delivered. Google refunds a subscription
   * left unacknowledged for three days.
   */
  async acknowledge(productId: string, purchaseToken: string): Promise<void> {
    await this.publisher(
      `purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
      'POST',
    );
  }

  private async googleCertificates(): Promise<Record<string, string>> {
    // Google rotates its keys every few days; an hour is safe
    if (this.certificates && Date.now() - this.certificates.at < 3_600_000) {
      return this.certificates.byKeyId;
    }
    const response = await this.fetch(GOOGLE_CERTS_URL);
    if (!response.ok) {
      throw new ServiceUnavailableException('GOOGLE_CERTIFICATES_UNAVAILABLE');
    }
    const byKeyId = (await response.json()) as Record<string, string>;
    this.certificates = { byKeyId, at: Date.now() };
    return byKeyId;
  }

  /**
   * Checks that a Pub/Sub push comes from Google: the bearer token of the
   * request is an OIDC token Google signed for our audience
   * (GOOGLE_PLAY_RTDN_AUDIENCE). A notification is then only a hint to
   * read the purchase again from Google: it carries no state we trust.
   */
  async verifyPush(authorization: string | undefined): Promise<void> {
    const audience = this.configService.get('GOOGLE_PLAY_RTDN_AUDIENCE');
    if (!this.enabled || !audience) {
      throw new ServiceUnavailableException('PLAY_STORE_PURCHASES_DISABLED');
    }
    const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException('MISSING_PUSH_TOKEN');
    let keyId: string | undefined;
    try {
      const header = JSON.parse(
        Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8'),
      ) as { kid?: string };
      keyId = header.kid;
    } catch {
      keyId = undefined;
    }
    const certificate = keyId && (await this.googleCertificates())[keyId];
    if (!certificate) throw new UnauthorizedException('INVALID_PUSH_TOKEN');
    try {
      verify(token, certificate, {
        algorithms: ['RS256'],
        audience,
        issuer: GOOGLE_ISSUERS,
      });
    } catch {
      throw new UnauthorizedException('INVALID_PUSH_TOKEN');
    }
  }

  /** The notification inside a Pub/Sub message; null when it is not ours */
  readNotification(data: string): GooglePlayNotification | null {
    try {
      const notification = JSON.parse(
        Buffer.from(data, 'base64').toString('utf8'),
      ) as GooglePlayNotification;
      return notification.packageName === this.packageName
        ? notification
        : null;
    } catch {
      return null;
    }
  }
}
