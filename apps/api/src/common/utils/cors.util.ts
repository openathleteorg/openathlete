/**
 * CORS utility functions for WebSocket gateways
 *
 * Note: These functions use process.env because they are used in WebSocket gateway
 * decorators where ConfigService is not directly available. The values are validated
 * by envValidationSchema in the ConfigModule.
 */

/**
 * Origins of the iOS (capacitor://) and Android (https://) app WebViews. The
 * apps can point at any instance, so every instance accepts them (#269).
 */
const NATIVE_APP_ORIGINS = ['capacitor://localhost', 'https://localhost'];

/**
 * Allowed origins: CORS_ORIGINS (comma-separated), else APP_URL, else the
 * Vite dev server, always with the native apps' origins.
 */
export const getAllowedOrigins = (): string[] => {
  const configured = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((origin) => origin.trim())
    : [process.env.APP_URL || 'http://localhost:5173'];
  return [...new Set([...configured, ...NATIVE_APP_ORIGINS])];
};

/**
 * CORS validation function for Socket.IO
 * Socket.IO accepts either a function with callback or a function returning boolean
 *
 * @param origin - The origin to validate
 * @param callback - Optional callback function for async validation
 * @returns boolean if no callback provided, void if callback is used
 */
export const corsOriginValidator = (
  origin: string | undefined,
  callback?: (err: Error | null, allow?: boolean) => void,
): boolean | void => {
  const allowedOrigins = getAllowedOrigins();

  // Allow requests with no origin (like mobile apps or curl requests)
  if (!origin) {
    if (callback) {
      return callback(null, true);
    }
    return true;
  }

  // Check if origin is in allowed list
  if (allowedOrigins.includes(origin)) {
    if (callback) {
      return callback(null, true);
    }
    return true;
  }

  // Also check if any allowed origin matches (for subdomain support)
  try {
    const originUrl = new URL(origin);
    const isAllowed = allowedOrigins.some((allowedOrigin) => {
      try {
        const allowedUrl = new URL(allowedOrigin);
        return originUrl.origin === allowedUrl.origin;
      } catch {
        return origin === allowedOrigin;
      }
    });

    if (callback) {
      return callback(null, isAllowed);
    }
    return isAllowed;
  } catch {
    // If URL parsing fails, do simple string comparison
    const isAllowed = allowedOrigins.includes(origin);
    if (callback) {
      return callback(null, isAllowed);
    }
    return isAllowed;
  }
};

/**
 * Routes any origin may call: the MCP endpoint, the OAuth routes MCP clients
 * call, and discovery documents. The consent routes (/oauth/authorize) stay
 * on the app's origins.
 */
export const isPublicCorsPath = (url: string): boolean =>
  /^\/(mcp|oauth\/(token|register|revoke)|\.well-known\/oauth-[a-z-]+)(\/|\?|$)/.test(
    url,
  ) && !/^\/mcp\/(connections|tokens|info|coaches)/.test(url);

export const MCP_CORS = {
  origin: '*',
  credentials: false,
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'Accept',
    'Mcp-Session-Id',
    'Mcp-Protocol-Version',
    'Mcp-Method',
    'Mcp-Name',
    'Last-Event-ID',
  ],
  exposedHeaders: [
    'WWW-Authenticate',
    'Mcp-Session-Id',
    'Mcp-Protocol-Version',
  ],
  maxAge: 86400,
};
