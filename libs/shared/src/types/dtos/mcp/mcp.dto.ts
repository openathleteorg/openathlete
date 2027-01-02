import { z } from 'zod';

/**
 * What an agent connected through MCP may do: `read` covers every tool that
 * only reads, `write` the tools that change the calendar, periods, metrics
 * and zones. Writing implies nothing about reading: agents ask for both.
 */
export const MCP_SCOPES = ['read', 'write'] as const;
export const mcpScopeSchema = z.enum(MCP_SCOPES);
export type McpScope = z.infer<typeof mcpScopeSchema>;

/**
 * What an app connected through OAuth to the activity import API may do:
 * send activity files to the user's calendar, nothing else.
 */
export const IMPORT_SCOPES = ['activities:import'] as const;

/** Every OAuth scope; each belongs to one resource (MCP or import) */
export const OAUTH_SCOPES = [...MCP_SCOPES, ...IMPORT_SCOPES] as const;
export type OAuthScope = (typeof OAUTH_SCOPES)[number];

/**
 * What a device of the user may do without a session: send Apple Health
 * data. Not an OAuth scope: no client can ask for it.
 */
export const HEALTH_SCOPES = ['health:write'] as const;
export type HealthScope = (typeof HEALTH_SCOPES)[number];

/** Anything an access can allow */
export type GrantScope = OAuthScope | HealthScope;

/** Lifetimes offered for a personal token, in days; null never expires */
export const PERSONAL_TOKEN_LIFETIMES = [30, 90, 365] as const;

export const createPersonalTokenDtoSchema = z.object({
  name: z.string().trim().min(1).max(60),
  scopes: z.array(mcpScopeSchema).min(1),
  expiresInDays: z
    .union([
      z.literal(PERSONAL_TOKEN_LIFETIMES[0]),
      z.literal(PERSONAL_TOKEN_LIFETIMES[1]),
      z.literal(PERSONAL_TOKEN_LIFETIMES[2]),
    ])
    .nullable(),
});

export type CreatePersonalTokenDto = z.infer<
  typeof createPersonalTokenDtoSchema
>;

/** An agent with access: an approved OAuth client or a personal token */
export type McpConnection = {
  mcpGrantId: number;
  kind: 'OAUTH' | 'PERSONAL_TOKEN';
  name: string;
  scopes: OAuthScope[];
  /** Personal token: its last characters */
  tokenHint: string | null;
  /** OAuth client: its website */
  clientUri: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
};

/** Shown once, when the token is created */
export type CreatedPersonalToken = {
  connection: McpConnection;
  token: string;
};

/** A coach of the athlete, and whether their AI assistants may use the data */
export type McpCoachAccessDto = {
  coachUserId: number;
  firstName: string;
  lastName: string;
  /** null: refused, as for every coach until the athlete allows it */
  grantedAt: Date | null;
};

export const createDeviceAccessDtoSchema = z.object({
  /** Random id the app creates and keeps: asking again replaces the access */
  deviceId: z.string().uuid().toLowerCase(),
  name: z.string().trim().min(1).max(60),
});

export type CreateDeviceAccessDto = z.infer<typeof createDeviceAccessDtoSchema>;

/** A device that sends data without a session, shown in the settings */
export type DeviceAccess = {
  mcpGrantId: number;
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  /** When it stops working, unless the app renews it before */
  expiresAt: Date | null;
};

/** The token is returned once: the device keeps it */
export type DeviceAccessToken = {
  mcpGrantId: number;
  token: string;
  expiresAt: Date;
};

/** Where agents connect, shown in the settings */
export type McpServerInfo = {
  url: string;
};

/** The query of an OAuth authorization request, as the client sent it */
export const oauthAuthorizeRequestSchema = z.object({
  response_type: z.string(),
  client_id: z.string().min(1).max(2048),
  redirect_uri: z.string().min(1).max(2048),
  code_challenge: z.string().optional(),
  code_challenge_method: z.string().optional(),
  scope: z.string().max(200).optional(),
  state: z.string().max(2048).optional(),
  resource: z.string().max(2048).optional(),
});

export type OAuthAuthorizeRequest = z.infer<typeof oauthAuthorizeRequestSchema>;

/** What the consent page shows about a valid authorization request */
export type OAuthAuthorizeDetails = {
  clientName: string;
  clientUri: string | null;
  logoUri: string | null;
  /** Host the user is sent back to, so they can tell who asks */
  redirectHost: string;
  scopes: OAuthScope[];
  /** The client already has access: approving updates it */
  alreadyConnected: boolean;
};

export const oauthDecisionDtoSchema = oauthAuthorizeRequestSchema.extend({
  approve: z.boolean(),
});

export type OAuthDecisionDto = z.infer<typeof oauthDecisionDtoSchema>;

/** Where the consent page sends the browser: back to the client */
export type OAuthDecisionResponse = {
  redirectTo: string;
};
