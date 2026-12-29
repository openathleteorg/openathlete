import { z } from 'zod';

import { ENV } from '../environment.enum';
import { NODE_ENV } from '../node-environment.enum';

// Secrets shipped as defaults in docker-compose.yml and in the example
// file. Instances must not run with them since they are public.
const PUBLIC_JWT_SECRETS = [
  'dev-jwt-secret-key-change-in-production-min-32-chars-long',
  'your-jwt-secret-key-change-this-in-production',
];

/**
 * Environment variable validation schema for the API application.
 * This schema ensures all required environment variables are present and valid
 * before the application starts. Missing or invalid variables will cause
 * the application to fail with clear error messages.
 */
const BUCKET_SETTINGS = [
  'BUCKET',
  'ACCESS_KEY_ID',
  'SECRET_ACCESS_KEY',
  'ENDPOINT',
  'REGION',
];

function streamBucketsAreComplete(data: Record<string, unknown>): boolean {
  const [main, copy] = ['STREAMS_S3', 'STREAMS_COPY_S3'].map(
    (prefix) =>
      BUCKET_SETTINGS.filter((name) => data[`${prefix}_${name}`]).length,
  );
  return [0, BUCKET_SETTINGS.length].includes(main) && [0, main].includes(copy);
}

export const ApiEnvSchema = z
  .object({
    // Core application configuration
    ENV: z
      .nativeEnum(ENV, {
        required_error:
          'ENV is required. Must be one of: development, staging, preview, production',
        invalid_type_error: 'ENV must be a valid environment enum value',
      })
      .describe(
        'Application environment (development, staging, preview, production)',
      ),

    NODE_ENV: z
      .nativeEnum(NODE_ENV, {
        required_error:
          'NODE_ENV is required. Must be one of: development, test, production',
        invalid_type_error:
          'NODE_ENV must be a valid Node.js environment enum value',
      })
      .describe('Node.js environment'),

    PORT: z
      .string()
      .regex(/^\d+$/, 'PORT must be a valid port number')
      .optional()
      .default('3000')
      .describe('Port number on which the server will listen'),

    SERVER_PORT: z
      .string()
      .regex(/^\d+$/, 'SERVER_PORT must be a valid port number')
      .optional()
      .describe('Server port (alternative to PORT)'),

    // Security & Authentication
    HASH_PEPPER: z
      .string()
      .min(1, 'HASH_PEPPER is required for password hashing security')
      .describe('Secret pepper value used for password hashing'),

    HASH_PEPPER_PREVIOUS: z
      .string()
      .optional()
      .describe(
        'The pepper HASH_PEPPER replaced: passwords and saved keys made with it keep working',
      ),

    JWT_SECRET_KEY: z
      .string()
      .min(
        32,
        'JWT_SECRET_KEY must be at least 32 characters long for security',
      )
      .refine((value) => !PUBLIC_JWT_SECRETS.includes(value), {
        message:
          'JWT_SECRET_KEY is a publicly known default: anyone could forge sessions. Generate one with `openssl rand -base64 48`',
      })
      .describe('Secret key used to sign and verify JWT tokens'),

    GARMIN_PERSONAL_API_ENABLED: z
      .string()
      .optional()
      .default('false')
      .transform((value) => value === 'true')
      .describe(
        'Opt in to Garmin Personal API for self-hosted personal use only',
      ),

    // Database
    DATABASE_URL: z
      .string()
      .url('DATABASE_URL must be a valid database connection URL')
      .min(1, 'DATABASE_URL is required for database connectivity')
      .describe('PostgreSQL database connection URL'),

    // Application URLs
    APP_URL: z
      .string()
      .url('APP_URL must be a valid URL')
      .optional()
      .describe(
        'Base URL of the application (e.g., https://app.openathlete.org)',
      ),

    FRONTEND_URL: z
      .string()
      .url('FRONTEND_URL must be a valid URL')
      .optional()
      .default('http://localhost:5173')
      .describe('Frontend application URL for redirects'),

    API_PUBLIC_URL: z
      .string()
      .url('API_PUBLIC_URL must be a valid URL')
      .optional()
      .describe(
        'Public URL of the API, where AI agents reach the MCP server and its OAuth endpoints. Defaults to APP_URL/api, as in the Docker Compose setup',
      ),

    CORS_ORIGINS: z
      .string()
      .optional()
      .describe('Comma-separated list of allowed CORS origins'),

    TRUST_PROXY: z
      .string()
      .optional()
      .describe(
        'Express "trust proxy" setting: a hop count or comma-separated addresses/presets. Defaults to private-network proxies',
      ),

    // Strava OAuth (optional)
    STRAVA_CLIENT_ID: z
      .string()
      .optional()
      .describe('Strava OAuth client ID (optional)'),

    STRAVA_CLIENT_SECRET: z
      .string()
      .optional()
      .describe('Strava OAuth client secret (optional)'),

    STRAVA_REDIRECT_URI: z
      .string()
      .url('STRAVA_REDIRECT_URI must be a valid URL')
      .optional()
      .describe('Strava OAuth redirect URI (optional)'),

    STRAVA_WEBHOOK_TOKEN: z
      .string()
      .optional()
      .describe('Token for verifying Strava webhook requests (optional)'),

    // Garmin OAuth (optional)
    GARMIN_CLIENT_ID: z
      .string()
      .optional()
      .describe('Garmin OAuth client ID (optional)'),

    GARMIN_CLIENT_SECRET: z
      .string()
      .optional()
      .describe('Garmin OAuth client secret (optional)'),

    GARMIN_REDIRECT_URI: z
      .string()
      .url('GARMIN_REDIRECT_URI must be a valid URL')
      .optional()
      .describe('Garmin OAuth redirect URI (optional)'),

    GARMIN_WEBHOOK_SECRET: z
      .string()
      .optional()
      .describe(
        'Secret path segment of the Garmin webhook URLs, APP_URL/api/provider/garmin/webhook/<secret>; Garmin notifications are refused without it',
      ),

    // While an instance moves from one Garmin app to another (evaluation key
    // to production key): the former app's credentials keep the accounts
    // connected through it working until their users connect again
    GARMIN_LEGACY_CLIENT_ID: z
      .string()
      .optional()
      .describe(
        'Client ID of the Garmin app this instance used before GARMIN_CLIENT_ID (optional)',
      ),

    GARMIN_LEGACY_CLIENT_SECRET: z
      .string()
      .optional()
      .describe('Client secret of that former Garmin app (optional)'),

    GARMIN_LEGACY_UNTIL: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'GARMIN_LEGACY_UNTIL must be YYYY-MM-DD')
      .optional()
      .describe(
        'Last day (YYYY-MM-DD) the former Garmin app keeps working, told to the users who must connect again (optional)',
      ),

    // Suunto OAuth (optional)
    SUUNTO_CLIENT_ID: z
      .string()
      .optional()
      .describe('Suunto OAuth client ID (optional)'),

    SUUNTO_CLIENT_SECRET: z
      .string()
      .optional()
      .describe('Suunto OAuth client secret (optional)'),

    SUUNTO_REDIRECT_URI: z
      .string()
      .url('SUUNTO_REDIRECT_URI must be a valid URL')
      .optional()
      .describe('Suunto OAuth redirect URI (optional)'),

    SUUNTO_SUBSCRIPTION_KEY: z
      .string()
      .optional()
      .describe('Suunto subscription key for API access (optional)'),

    SUUNTO_WEBHOOK_SECRET: z
      .string()
      .optional()
      .describe(
        'Notification secret of the Suunto app, to verify its webhooks (optional)',
      ),

    // Coros: no credentials, each connection registers its own OAuth client
    COROS_REDIRECT_URI: z
      .string()
      .url('COROS_REDIRECT_URI must be a valid URL')
      .optional()
      .describe('Coros OAuth redirect URI. Defaults to APP_URL (optional)'),

    // Concept2 OAuth (optional)
    CONCEPT2_CLIENT_ID: z
      .string()
      .optional()
      .describe('Concept2 OAuth client ID (optional)'),

    CONCEPT2_CLIENT_SECRET: z
      .string()
      .optional()
      .describe('Concept2 OAuth client secret (optional)'),

    CONCEPT2_REDIRECT_URI: z
      .string()
      .url('CONCEPT2_REDIRECT_URI must be a valid URL')
      .optional()
      .describe('Concept2 OAuth redirect URI (optional)'),

    CONCEPT2_WEBHOOK_SECRET: z
      .string()
      .optional()
      .describe('Secret in the Concept2 webhook URL (optional)'),

    // Polar OAuth (optional)
    POLAR_CLIENT_ID: z
      .string()
      .optional()
      .describe('Polar OAuth client ID (optional)'),

    POLAR_CLIENT_SECRET: z
      .string()
      .optional()
      .describe('Polar OAuth client secret (optional)'),

    POLAR_REDIRECT_URI: z
      .string()
      .url('POLAR_REDIRECT_URI must be a valid URL')
      .optional()
      .describe('Polar OAuth redirect URI (optional)'),

    POLAR_WEBHOOK_URL: z
      .string()
      .url('POLAR_WEBHOOK_URL must be a valid URL')
      .optional()
      .describe('URL where Polar webhooks will be received (optional)'),

    POLAR_WEBHOOK_SECRET_KEY: z
      .string()
      .optional()
      .describe('Secret key for verifying Polar webhook requests (optional)'),

    // Email through Resend (optional), the first transport tried
    RESEND_API_KEY: z
      .string()
      .optional()
      .describe(
        'Resend API key, which turns email on through Resend (optional)',
      ),

    RESEND_WEBHOOK_SECRET: z
      .string()
      .optional()
      .describe(
        'Signing secret of the Resend webhook (whsec_...); POST /api/webhooks/resend answers 503 without it (optional)',
      ),

    RESEND_NEWS_SEGMENT_ID: z
      .string()
      .optional()
      .describe(
        'Resend segment that holds the people who agreed to receive news; without it contacts are not synced (optional)',
      ),

    // Deprecated: replaced by RESEND_API_KEY, to be removed
    BREVO_API_KEY: z
      .string()
      .optional()
      .describe(
        'Deprecated, use RESEND_API_KEY. Brevo (formerly Sendinblue) API key for email service (optional)',
      ),

    BREVO_FROM_EMAIL: z
      .string()
      .email('BREVO_FROM_EMAIL must be a valid email address')
      .optional()
      .describe('Default sender email address for Brevo emails (optional)'),

    // Email through any SMTP server, used when neither RESEND_API_KEY nor BREVO_API_KEY is set
    SMTP_HOST: z
      .string()
      .optional()
      .describe('SMTP server host name, which turns email on (optional)'),

    SMTP_PORT: z
      .string()
      .regex(/^\d+$/, 'SMTP_PORT must be a valid port number')
      .optional()
      .transform((val) => (val === undefined ? undefined : Number(val)))
      .describe('SMTP server port. Default: 465 with SMTP_SECURE, else 587'),

    SMTP_SECURE: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => (val === undefined ? undefined : val === 'true'))
      .describe(
        'true for implicit TLS (usually port 465); false upgrades with STARTTLS when the server offers it. Default: true on port 465',
      ),

    SMTP_USER: z
      .string()
      .optional()
      .describe('SMTP user name, when the server requires authentication'),

    SMTP_PASSWORD: z
      .string()
      .optional()
      .describe('SMTP password, when the server requires authentication'),

    EMAIL_FROM: z
      .string()
      .email('EMAIL_FROM must be a valid email address')
      .optional()
      .describe(
        'Sender address of every email, for Resend, Brevo and SMTP. Default: BREVO_FROM_EMAIL, else noreply@openathlete.org',
      ),

    EMAIL_FROM_NAME: z
      .string()
      .max(60)
      .optional()
      .describe('Sender name shown in inboxes. Default: OpenAthlete'),

    EMAIL_REPLY_TO: z
      .string()
      .email('EMAIL_REPLY_TO must be a valid email address')
      .optional()
      .describe(
        'Where replies to the emails go, when the sender address is not read (optional)',
      ),

    EMAIL_SIGNATURE: z
      .string()
      .max(60)
      .optional()
      .describe(
        'Name that signs the emails written in person (onboarding, monthly recap, news): setting it turns those emails on (optional)',
      ),

    // Single sign-on through an OpenID Connect provider (optional)
    OIDC_ISSUER: z
      .string()
      .url('OIDC_ISSUER must be a valid URL')
      .optional()
      .describe(
        'Issuer URL of an OpenID Connect provider (Authentik, Keycloak, Authelia...): with OIDC_CLIENT_ID, adds a sign-in button',
      ),

    OIDC_CLIENT_ID: z
      .string()
      .optional()
      .describe('Client ID of OpenAthlete at the OpenID Connect provider'),

    OIDC_CLIENT_SECRET: z
      .string()
      .optional()
      .describe(
        'Client secret, for a confidential client; empty for a public one (PKCE only)',
      ),

    OIDC_NAME: z
      .string()
      .max(40)
      .optional()
      .describe('Name on the sign-in button. Default: SSO'),

    OIDC_AUTO_PROVISION: z
      .string()
      .optional()
      .default('false')
      .transform((value) => value === 'true')
      .describe(
        'Create the account on a first OpenID Connect sign-in whatever SIGNUP_MODE: the provider already decides who may sign in. Default: false',
      ),

    // Who may create an account
    SIGNUP_MODE: z
      .enum(['open', 'invite', 'closed'])
      .default('open')
      .describe(
        'open: anyone can sign up; invite: only with an invitation from a coach or athlete; closed: nobody, except the first account of the instance and OIDC sign-ins when OIDC_AUTO_PROVISION=true',
      ),

    // Where the hosted instance hears about new accounts (optional)
    SIGNUP_NOTIFICATION_EMAIL: z
      .string()
      .email('SIGNUP_NOTIFICATION_EMAIL must be a valid email address')
      .optional()
      .describe(
        'Receives an email for each new account (optional, needs email)',
      ),

    // Where the hosted instance hears about athletes looking for a coach
    COACH_SEARCH_NOTIFY_EMAIL: z
      .string()
      .email('COACH_SEARCH_NOTIFY_EMAIL must be a valid email address')
      .optional()
      .describe(
        'Receives the "I\'m looking for a coach" requests of athletes; unset hides the form (optional, needs email)',
      ),

    // Where the hosted instance receives the quote requests of its website
    ORGANISATION_QUOTE_NOTIFY_EMAIL: z
      .string()
      .email('ORGANISATION_QUOTE_NOTIFY_EMAIL must be a valid email address')
      .optional()
      .describe(
        'Receives the Organisation quote requests sent from the website; unset answers them with 503 (optional, needs email)',
      ),

    // Where the hosted instance hears about coaches who want help moving over
    MIGRATION_HELP_NOTIFY_EMAIL: z
      .string()
      .email('MIGRATION_HELP_NOTIFY_EMAIL must be a valid email address')
      .optional()
      .describe(
        'Receives the requests of coaches who want help moving their team from another tool; unset hides the offer (optional, needs email)',
      ),

    // AI Services (optional)
    OPENAI_API_KEY: z
      .string()
      .optional()
      .describe('OpenAI API key for AI-powered features (optional)'),

    GOOGLE_GENERATIVE_AI_API_KEY: z
      .string()
      .optional()
      .describe('Google Generative AI API key (optional)'),

    // Instance AI keys (above, and any provider's standard variable such as
    // ANTHROPIC_API_KEY) are "hosted AI". Users can always use their own keys.
    AI_HOSTED_ACCESS: z
      .enum(['subscribers', 'everyone', 'none'])
      .optional()
      .describe(
        'Who may use the instance AI keys: subscribers (paid plan with AI), everyone, or none. Default: subscribers when Stripe is configured, everyone otherwise',
      ),

    AI_HOSTED_MONTHLY_BUDGET_USD: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'AI_HOSTED_MONTHLY_BUDGET_USD must be a number')
      .optional()
      .transform((val) => (val === undefined ? undefined : Number(val)))
      .describe(
        "What each user may spend per month on the instance AI keys, in US dollars at the providers' prices, spread over the weeks. Used when AI_HOSTED_BUDGET_SHARE is not set. Unset: no limit without Stripe",
      ),

    // Weekly allowance of each offer on the instance AI keys: a share of the
    // offer's reference price. Read leniently (an invalid value turns hosted
    // AI off with an error in the logs) so that a typo never stops the API.
    AI_HOSTED_BUDGET_SHARE: z
      .string()
      .optional()
      .describe(
        "Share of each offer's price spent on the instance AI keys, between 0 and 1. Required, with AI_EUR_TO_USD, for hosted AI on an instance with Stripe (unless AI_HOSTED_MONTHLY_BUDGET_USD is set)",
      ),
    AI_HOSTED_BUDGET_SHARE_SUPPORTER: z
      .string()
      .optional()
      .describe('AI_HOSTED_BUDGET_SHARE for the Supporter offer only'),
    AI_HOSTED_BUDGET_SHARE_COACH: z
      .string()
      .optional()
      .describe('AI_HOSTED_BUDGET_SHARE for the Coach offer only'),
    AI_HOSTED_BUDGET_SHARE_COACH_PRO: z
      .string()
      .optional()
      .describe('AI_HOSTED_BUDGET_SHARE for the Coach Pro offer only'),
    AI_HOSTED_BUDGET_SHARE_CLUB: z
      .string()
      .optional()
      .describe('AI_HOSTED_BUDGET_SHARE for the Club offer only'),
    AI_HOSTED_BUDGET_SHARE_CLUB_PLUS: z
      .string()
      .optional()
      .describe('AI_HOSTED_BUDGET_SHARE for the Club+ offer only'),
    AI_HOSTED_BUDGET_SHARE_COACH_SEAT: z
      .string()
      .optional()
      .describe('AI_HOSTED_BUDGET_SHARE for athletes a coach makes Supporters'),
    AI_EUR_TO_USD: z
      .string()
      .optional()
      .describe(
        'US dollars per euro, to turn the share of a price in euros into a budget at the AI providers, who charge in dollars',
      ),

    AI_ALLOW_CUSTOM_ENDPOINTS: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => (val === undefined ? undefined : val === 'true'))
      .describe(
        'Let users add OpenAI-compatible endpoints by URL (Ollama, vLLM...) and providers on local URLs. The server calls these URLs, so keep it off on public instances. Default: on without Stripe, off with Stripe',
      ),

    // Instance-wide OpenAI-compatible endpoint (LiteLLM, Ollama, vLLM, LM
    // Studio, OpenRouter, a company proxy). Set by the administrator, so
    // AI_ALLOW_CUSTOM_ENDPOINTS, which limits what users may add, does not
    // apply to it. Without AI_BASE_URL nothing changes.
    // These are read leniently by modules/ai/instance-endpoint.ts: a wrong
    // value turns the feature off with a clear error in the logs at boot,
    // never a crash, and never a fallback to another provider.
    AI_BASE_URL: z
      .string()
      .optional()
      .describe(
        'Base URL (http or https, no credentials) of one OpenAI-compatible endpoint, up to and including /v1, that every instance AI call goes through. Model names are free-form (AI_MODEL_DEFAULT, AI_MODEL_<FEATURE>) and passed through unchanged',
      ),
    AI_API_KEY: z
      .string()
      .optional()
      .describe('Key for AI_BASE_URL (leave empty for gateways without one)'),
    AI_STRUCTURED_OUTPUT: z
      .string()
      .optional()
      .describe(
        'How structured answers are requested from AI_BASE_URL: json_schema (default: the backend is asked for JSON-schema output, and the schema goes in the prompt if it refuses) or json_prompt (the schema always goes in the prompt, for backends that reject or mishandle recursive schemas)',
      ),
    AI_TRANSCRIPTION_BASE_URL: z
      .string()
      .optional()
      .describe(
        'Base URL of an OpenAI-compatible /audio/transcriptions endpoint for voice notes. Default: AI_BASE_URL, else OpenAI',
      ),
    AI_TRANSCRIPTION_API_KEY: z
      .string()
      .optional()
      .describe(
        'Key for voice-note transcription. Default: AI_API_KEY with AI_BASE_URL, else OPENAI_API_KEY',
      ),
    AI_TRANSCRIPTION_MODEL: z
      .string()
      .optional()
      .describe('Transcription model name (default: whisper-1)'),
    AI_TRANSCRIPTION_LANGUAGE: z
      .string()
      .optional()
      .describe(
        "ISO 639-1 language of voice notes for every user, or 'auto' to let the model detect it. Default: each user's app language",
      ),

    // Models used with the instance keys, as provider/model. Users with their
    // own keys pick their models in the settings.
    AI_MODEL_DEFAULT: z
      .string()
      .optional()
      .describe(
        'Instance model for every AI feature without its own variable (e.g. openai/gpt-5.6-luna, anthropic/claude-haiku-5-5)',
      ),
    AI_MODEL_FEEDBACK_EXTRACTION: z
      .string()
      .optional()
      .describe(
        'Instance model extracting RPE and injuries from athlete feedback',
      ),
    AI_MODEL_EVENT_GENERATION: z
      .string()
      .optional()
      .describe('AI model for event generation agent (e.g., gpt-4o, gpt-5.1)'),
    AI_MODEL_EVENT_MODIFICATION: z
      .string()
      .optional()
      .describe(
        'AI model for event modification agent (e.g., gpt-4o, gpt-5.1)',
      ),
    AI_MODEL_EXTRACT_INJURY: z
      .string()
      .optional()
      .describe('Deprecated: use AI_MODEL_FEEDBACK_EXTRACTION'),
    AI_MODEL_EXTRACT_RPE: z
      .string()
      .optional()
      .describe('Deprecated: use AI_MODEL_FEEDBACK_EXTRACTION'),
    AI_MODEL_POST_ACTIVITY_FEEDBACK: z
      .string()
      .optional()
      .describe(
        'AI model for post-activity feedback questions (e.g. google/gemini-2.5-flash)',
      ),
    AI_MODEL_TRIMP_ESTIMATION: z
      .string()
      .optional()
      .describe('AI model for TRIMP estimation agent (e.g., gpt-4o, gpt-5.1)'),
    AI_MODEL_ACTIVITY_SUMMARY: z
      .string()
      .optional()
      .describe(
        'AI model for the summary of an activity (e.g. anthropic/claude-haiku-5-5)',
      ),
    AI_MODEL_TRAINING_INSIGHTS: z
      .string()
      .optional()
      .describe(
        'Instance model for the weekly review, session explanations and athlete digests',
      ),
    AI_MODEL_PLAN_IMPORT: z
      .string()
      .optional()
      .describe(
        'Instance model reading a pasted plan or its screenshot into sessions; it must accept images',
      ),
    AI_MODEL_COACH_WRITING: z
      .string()
      .optional()
      .describe('Instance model drafting coach replies and note suggestions'),

    // Redis
    REDIS_URL: z
      .string()
      .url('REDIS_URL must be a valid Redis connection URL')
      .optional()
      .default('redis://localhost:6379/0')
      .describe('Redis connection URL for queue and caching'),

    FEATURES_CLOCK: z
      .string()
      .regex(
        /^\d{4}-\d{2}-\d{2}$/,
        'FEATURES_CLOCK must be a date (YYYY-MM-DD)',
      )
      .optional()
      .describe(
        'Testing only: the day the Supporter feature registry takes as today (early access). Without Stripe it changes nothing',
      ),

    OPEN_METEO_BASE_URL: z
      .string()
      .url('OPEN_METEO_BASE_URL must be a URL')
      .optional()
      .describe(
        'Open-Meteo to ask for activity weather instead of the public api.open-meteo.com and archive-api.open-meteo.com: a self-hosted Open-Meteo, a proxy, or the fake in the E2E stack. Serves /v1/forecast, and /v1/archive unless OPEN_METEO_ARCHIVE_BASE_URL is set',
      ),

    OPEN_METEO_ARCHIVE_BASE_URL: z
      .string()
      .url('OPEN_METEO_ARCHIVE_BASE_URL must be a URL')
      .optional()
      .describe(
        'Open-Meteo to ask for past weather (/v1/archive) when it runs on another host than OPEN_METEO_BASE_URL. Unset, archive requests go to OPEN_METEO_BASE_URL, or to the public archive-api.open-meteo.com',
      ),

    OPEN_METEO_GEOCODING_BASE_URL: z
      .string()
      .url('OPEN_METEO_GEOCODING_BASE_URL must be a URL')
      .optional()
      .describe(
        'Open-Meteo geocoder to ask for place names (/v1/search) instead of the public geocoding-api.open-meteo.com. It is its own host, so it does not follow OPEN_METEO_BASE_URL',
      ),

    // Stripe (optional, required for subscription features)
    STRIPE_SECRET_KEY: z
      .string()
      .optional()
      .describe('Stripe secret key for payment processing (optional)'),

    STRIPE_API_URL: z
      .string()
      .url('STRIPE_API_URL must be a URL')
      .optional()
      .describe(
        'Testing only: the Stripe API to call instead of api.stripe.com (stripe-mock in the E2E stack)',
      ),

    STRIPE_PRICE_SUPPORTER_MONTHLY: z
      .string()
      .optional()
      .describe('Stripe price ID of the monthly Supporter subscription'),

    STRIPE_PRICE_SUPPORTER_YEARLY: z
      .string()
      .optional()
      .describe('Stripe price ID of the yearly Supporter subscription'),

    STRIPE_WEBHOOK_SECRET: z
      .string()
      .optional()
      .describe(
        'Stripe webhook secret for verifying webhook requests (optional)',
      ),

    // Funding tiers of the transparency page (optional, hosted instance only)
    TRANSPARENCY_TIER_1_EUR: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'TRANSPARENCY_TIER_1_EUR must be a number')
      .optional()
      .transform((val) => (val === undefined ? undefined : Number(val)))
      .describe(
        'Monthly revenue, in euros excluding VAT, at which funding tier 1 of the transparency page is reached. Only its progress is published. Unset (any tier): the page shows the Supporter count alone',
      ),

    TRANSPARENCY_TIER_2_EUR: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'TRANSPARENCY_TIER_2_EUR must be a number')
      .optional()
      .transform((val) => (val === undefined ? undefined : Number(val)))
      .describe(
        'Monthly revenue, in euros excluding VAT, at which funding tier 2 of the transparency page is reached. Only its progress is published. Unset (any tier): the page shows the Supporter count alone',
      ),

    TRANSPARENCY_TIER_3_EUR: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'TRANSPARENCY_TIER_3_EUR must be a number')
      .optional()
      .transform((val) => (val === undefined ? undefined : Number(val)))
      .describe(
        'Monthly revenue, in euros excluding VAT, at which funding tier 3 of the transparency page is reached. Only its progress is published. Unset (any tier): the page shows the Supporter count alone',
      ),

    TRANSPARENCY_TIER_4_EUR: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'TRANSPARENCY_TIER_4_EUR must be a number')
      .optional()
      .transform((val) => (val === undefined ? undefined : Number(val)))
      .describe(
        'Monthly revenue, in euros excluding VAT, at which funding tier 4 of the transparency page is reached. Only its progress is published. Unset (any tier): the page shows the Supporter count alone',
      ),

    TRANSPARENCY_TIER_5_EUR: z
      .string()
      .regex(/^\d+(\.\d+)?$/, 'TRANSPARENCY_TIER_5_EUR must be a number')
      .optional()
      .transform((val) => (val === undefined ? undefined : Number(val)))
      .describe(
        'Optional fifth funding tier of the transparency page, a small team, above tier 4. Unset: the page shows it as a horizon without progress',
      ),

    STRIPE_CHECKOUT_TERMS_CONSENT: z
      .string()
      .optional()
      .default('false')
      .transform((val) => val === 'true')
      .describe(
        'Set to "true" once the terms of service URL is set in the Stripe Dashboard (Settings > Public details): the customer then accepts the terms of sale on the Stripe payment page instead of in the app. Stripe refuses to create a checkout session with it while that URL is missing (scripts/stripe/check-checkout.ts checks)',
      ),

    // Support campaign (optional, hosted instance only)
    SUPPORT_CAMPAIGN_START: z
      .string()
      .optional()
      .describe(
        "First day (YYYY-MM-DD, in each user's own time zone) of the support campaign: a banner on the dashboard with the share of the running costs the Supporters cover. Needs Stripe and SUPPORT_CAMPAIGN_END. Unset or invalid: no campaign",
      ),

    SUPPORT_CAMPAIGN_END: z
      .string()
      .optional()
      .describe(
        'Last day (YYYY-MM-DD, included) of the support campaign. A banner closed earlier comes back once for its last four days',
      ),

    SUPPORT_LETTER_INCLUDE_RECAP: z
      .string()
      .optional()
      .default('false')
      .transform((val) => val === 'true')
      .describe(
        'The letter of the support campaign goes by email to those who asked for news. Set to "true" to send it to the subscribers of the monthly recap as well, with a one-click unsubscribe from that list',
      ),

    // App Store in-app purchases (optional, hosted iOS app only)
    APPLE_IAP_APP_ID: z
      .string()
      .regex(
        /^\d+$/,
        'APPLE_IAP_APP_ID must be the numeric Apple ID of the app',
      )
      .optional()
      .describe(
        'Apple ID of the iOS app (App Store Connect > App Information); enables Supporter subscriptions bought in the iOS app (optional)',
      ),

    // Google Play Billing (optional, hosted Android app only)
    GOOGLE_PLAY_PACKAGE_NAME: z
      .string()
      .optional()
      .describe(
        'Package name of the Android app on Google Play (org.openathlete). With GOOGLE_PLAY_SERVICE_ACCOUNT_JSON, enables Supporter subscriptions bought in the Android app (optional)',
      ),

    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: z
      .string()
      .optional()
      .describe(
        'Key of a Google Cloud service account allowed to read and acknowledge purchases of the app in the Play Console, as JSON or as the path of its JSON file. Used to check every purchase the Android app reports with the Android Publisher API',
      ),

    GOOGLE_PLAY_RTDN_AUDIENCE: z
      .string()
      .optional()
      .describe(
        'Audience of the Cloud Pub/Sub push subscription that delivers the Real-time developer notifications of Google Play to /subscription/google/notifications. Without it, notifications are refused: renewals and cancellations then show only when the app is opened',
      ),

    // Images in notes and messages, on S3-compatible storage (optional)
    S3_BUCKET: z
      .string()
      .optional()
      .describe(
        'Bucket for the images users add to notes and messages; with the access keys, turns images on (optional)',
      ),

    S3_ACCESS_KEY_ID: z
      .string()
      .optional()
      .describe('Access key ID of the storage (optional)'),

    S3_SECRET_ACCESS_KEY: z
      .string()
      .optional()
      .describe('Secret access key of the storage (optional)'),

    S3_ENDPOINT: z
      .string()
      .url('S3_ENDPOINT must be a valid URL')
      .optional()
      .describe(
        'Endpoint of an S3-compatible service (Cloudflare R2, MinIO, Scaleway...). Unset: Amazon S3',
      ),

    S3_REGION: z
      .string()
      .optional()
      .describe(
        'Region of the bucket. Default: auto (R2), us-east-1 elsewhere',
      ),

    S3_FORCE_PATH_STYLE: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => val === 'true')
      .describe('true for services that need path-style URLs, such as MinIO'),

    // Apart from S3_*: a bucket set up for images must not start holding
    // every activity after an update
    KEEP_ACTIVITY_FILES: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => val === 'true')
      .describe(
        'true to keep the original file (FIT, GPX, TCX) of each newly imported activity in the S3_* bucket. Default: off',
      ),

    ACTIVITY_FILE_RETENTION_DAYS: z
      .string()
      .regex(
        /^[1-9]\d{0,4}$/,
        'ACTIVITY_FILE_RETENTION_DAYS must be a number of days, from 1 to 99999',
      )
      .optional()
      .transform((val) => (val === undefined ? undefined : Number(val)))
      .describe(
        'Days an original activity file is kept after its import, then deleted; the activity stays. Unset: kept as long as the activity',
      ),

    // Recordings of old activities, on S3-compatible storage (optional)
    STREAMS_S3_BUCKET: z
      .string()
      .optional()
      .describe(
        'Private bucket the recordings of activities older than 90 days move to, out of PostgreSQL. Unset: they all stay in PostgreSQL',
      ),

    STREAMS_S3_ACCESS_KEY_ID: z
      .string()
      .optional()
      .describe('Access key ID of that bucket'),

    STREAMS_S3_SECRET_ACCESS_KEY: z
      .string()
      .optional()
      .describe('Secret access key of that bucket'),

    STREAMS_S3_ENDPOINT: z
      .string()
      .url('STREAMS_S3_ENDPOINT must be a valid URL')
      .optional()
      .describe('Endpoint of its S3-compatible service'),

    STREAMS_S3_REGION: z
      .string()
      .optional()
      .describe('Region of that bucket (auto on Cloudflare R2)'),

    STREAMS_COPY_S3_BUCKET: z
      .string()
      .optional()
      .describe(
        'Second bucket, at another provider, holding a copy of every recording of STREAMS_S3_BUCKET; read when the first one does not answer',
      ),

    STREAMS_COPY_S3_ACCESS_KEY_ID: z
      .string()
      .optional()
      .describe('Access key ID of that bucket'),

    STREAMS_COPY_S3_SECRET_ACCESS_KEY: z
      .string()
      .optional()
      .describe('Secret access key of that bucket'),

    STREAMS_COPY_S3_ENDPOINT: z
      .string()
      .url('STREAMS_COPY_S3_ENDPOINT must be a valid URL')
      .optional()
      .describe('Endpoint of its S3-compatible service'),

    STREAMS_COPY_S3_REGION: z
      .string()
      .optional()
      .describe('Region of that bucket (auto on Cloudflare R2)'),

    // Firebase
    FIREBASE_FUNCTIONS_URL: z
      .string()
      .url('FIREBASE_FUNCTIONS_URL must be a valid URL')
      .optional()
      .describe('Firebase Cloud Functions URL (optional)'),

    FIREBASE_SERVICE_ACCOUNT_JSON: z
      .string()
      .optional()
      .describe(
        'Firebase Admin service account JSON as a string (optional, required for Firebase Auth ID token verification)',
      ),

    // Feature flags
    ENABLE_ACTIVITY_IMPORT: z
      .string()
      .optional()
      .default('false')
      .transform((val) => val === 'true')
      .describe('Enable activity import queue processing'),

    ENABLE_ACTIVITY_PROCESSING: z
      .string()
      .optional()
      .default('false')
      .transform((val) => val === 'true')
      .describe('Enable activity processing queue'),

    ENABLE_TRAINING_LOAD_ESTIMATION: z
      .string()
      .optional()
      .default('false')
      .transform((val) => val === 'true')
      .describe('Enable training load estimation processing'),

    // Monitoring & Error Tracking
    POSTHOG_PROJECT_TOKEN: z
      .string()
      .optional()
      .describe(
        'PostHog project token. Unset: no error, log or event leaves the API',
      ),
    POSTHOG_HOST: z
      .string()
      .url('POSTHOG_HOST must be a valid URL')
      .default('https://eu.i.posthog.com')
      .describe('PostHog ingestion host'),

    // Domain verification for the ChatGPT app directory (hosted instance)
    OPENAI_APPS_CHALLENGE_TOKEN: z
      .string()
      .optional()
      .describe(
        'Token OpenAI asks for at /.well-known/openai-apps-challenge to verify the domain of an app listed in ChatGPT. Unset: 404',
      ),

    // Normalization processor configuration (optional)
    NORMALIZATION_MIN_MOVING_SPEED_MS: z
      .string()
      .optional()
      .describe('Minimum moving speed in m/s for normalization processor'),
    NORMALIZATION_MIN_SPEED_DEN_MS: z
      .string()
      .optional()
      .describe('Minimum speed denominator in m/s for normalization processor'),
  })
  .refine(
    (data) => {
      // Ensure either PORT or SERVER_PORT is provided (PORT has a default, so this should always pass)
      return data.PORT || data.SERVER_PORT;
    },
    {
      message: 'Either PORT or SERVER_PORT must be provided',
      path: ['PORT'],
    },
  )
  // A half-configured copy would leave recordings without one, silently
  .refine((data) => streamBucketsAreComplete(data), {
    message:
      'STREAMS_S3_* must be set all together or not at all, and so must STREAMS_COPY_S3_*, which needs STREAMS_S3_*',
    path: ['STREAMS_S3_BUCKET'],
  });

export type ApiEnvSchemaType = z.infer<typeof ApiEnvSchema>;
