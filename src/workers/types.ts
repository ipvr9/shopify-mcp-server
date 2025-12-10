/**
 * Cloudflare Workers environment bindings and types
 */

export interface Env {
  // Kinde OAuth configuration
  KINDE_DOMAIN: string;
  KINDE_CLIENT_ID: string;
  KINDE_CLIENT_SECRET: string;
  KINDE_AUDIENCE: string;

  // Shopify configuration
  SHOPIFY_ACCESS_TOKEN: string;
  MYSHOPIFY_DOMAIN: string;

  // Cloudflare bindings
  OAUTH_STATE_KV: KVNamespace;

  // User authorization
  ALLOWED_USERS: string; // Comma-separated email list

  // Cookie encryption for approval dialog
  COOKIE_ENCRYPTION_KEY: string; // Secret for signing approval cookies
}

export interface OAuthState {
  client_id: string;
  redirect_uri: string;
  state: string;
  code_challenge: string;
  code_challenge_method: string;
  scope?: string;
  resource?: string;
}

export interface AuthorizationData {
  kinde_token: string;
  kinde_refresh: string;
  code_challenge: string;
  expires_at: number;
  user_email?: string;
}

export interface UserClaims {
  sub: string;
  email: string;
  given_name?: string;
  family_name?: string;
  [key: string]: any;
}
