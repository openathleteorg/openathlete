import { z } from 'zod';

/**
 * A random value the native app makes for one sign-in: its `state`, and the
 * PKCE verifier that binds the one-time code to the app (RFC 8252). Base64url,
 * 43 to 128 characters, like a PKCE verifier.
 */
export const oidcAppSecretSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43,128}$/, 'Expected 43 to 128 base64url characters');

/**
 * Where the API sends the native app back after an OpenID Connect sign-in,
 * through the app's URL scheme (Info.plist). Fixed: never taken from a request.
 */
export const OIDC_APP_RETURN_URL = 'org.openathlete://auth/sso';

/**
 * The one-time code the API hands the web app after an OpenID Connect
 * sign-in, exchanged for the session tokens. The native app adds the PKCE
 * verifier of the challenge it started with: its code works with it only.
 */
export const oidcExchangeDtoSchema = z.object({
  code: z.string().uuid(),
  verifier: oidcAppSecretSchema.optional(),
});

export type OidcExchangeDto = z.infer<typeof oidcExchangeDtoSchema>;

/** Why an OpenID Connect sign-in ended without a session */
export const OIDC_ERRORS = [
  'signup_closed',
  'signup_invite_only',
  'email_unverified',
  'failed',
] as const;
export type OidcError = (typeof OIDC_ERRORS)[number];
