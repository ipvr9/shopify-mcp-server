/**
 * OAuth 2.1 with PKCE Provider for Kinde Auth
 *
 * This module implements the OAuth flow required for MCP remote servers.
 * It's designed to be auth-provider agnostic - you can swap Kinde for any
 * OAuth 2.1 compatible provider by updating the token exchange endpoints.
 */

import { Env, OAuthState, AuthorizationData } from './types.js';

/**
 * OAuth 2.1 metadata endpoint (required by MCP spec)
 */
export async function handleMetadata(env: Env, baseUrl: string): Promise<Response> {
  const metadata = {
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/oauth/authorize`,
    token_endpoint: `${baseUrl}/oauth/token`,
    registration_endpoint: `${baseUrl}/oauth/register`,
    jwks_uri: `${env.KINDE_DOMAIN}/.well-known/jwks`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["client_secret_basic", "none"],
    scopes_supported: [
      "shopify:products:read",
      "shopify:products:write",
      "shopify:collections:read",
      "shopify:collections:write",
      "shopify:orders:read",
      "shopify:orders:write",
      "shopify:customers:read",
      "shopify:customers:write"
    ],
  };

  return new Response(JSON.stringify(metadata), {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

/**
 * Dynamic client registration (MCP requirement)
 * MCP clients handle their own security via PKCE
 */
export async function handleRegister(request: Request): Promise<Response> {
  const body = await request.json() as any;

  // Generate client credentials (not used for security with PKCE)
  const clientId = crypto.randomUUID();
  const clientSecret = crypto.randomUUID();

  return new Response(JSON.stringify({
    client_id: clientId,
    client_secret: clientSecret,
    client_name: body.client_name || "MCP Client",
    redirect_uris: body.redirect_uris || [],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none", // PKCE handles security
  }), {
    status: 201,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Authorization endpoint - redirect to Kinde (or your auth provider)
 *
 * To swap auth providers:
 * 1. Update the kindeAuthUrl to point to your provider's authorization endpoint
 * 2. Update the parameter names to match your provider's OAuth spec
 * 3. Ensure your provider supports OAuth 2.1 with PKCE
 */
export async function handleAuthorize(
  request: Request,
  env: Env,
  baseUrl: string
): Promise<Response> {
  const url = new URL(request.url);
  const params: OAuthState = {
    client_id: url.searchParams.get("client_id") || "",
    redirect_uri: url.searchParams.get("redirect_uri") || "",
    state: url.searchParams.get("state") || "",
    code_challenge: url.searchParams.get("code_challenge") || "",
    code_challenge_method: url.searchParams.get("code_challenge_method") || "",
    scope: url.searchParams.get("scope") || undefined,
    resource: url.searchParams.get("resource") || undefined,
  };

  // Validate required OAuth params
  if (!params.client_id || !params.redirect_uri || !params.code_challenge) {
    return new Response("Missing required OAuth parameters", { status: 400 });
  }

  // Store OAuth state in KV (expires in 10 minutes)
  const stateKey = params.state || crypto.randomUUID();
  await env.OAUTH_STATE_KV.put(
    `state:${stateKey}`,
    JSON.stringify(params),
    { expirationTtl: 600 }
  );

  // Build auth provider URL (Kinde in this case)
  // REPLACE THIS SECTION to use a different OAuth provider
  const authProviderUrl = new URL(`${env.KINDE_DOMAIN}/oauth2/auth`);
  authProviderUrl.searchParams.set("client_id", env.KINDE_CLIENT_ID);
  authProviderUrl.searchParams.set("response_type", "code");
  authProviderUrl.searchParams.set("redirect_uri", `${baseUrl}/oauth/callback`);
  authProviderUrl.searchParams.set("scope", "openid profile email offline");
  authProviderUrl.searchParams.set("state", stateKey);
  authProviderUrl.searchParams.set("audience", env.KINDE_AUDIENCE);
  authProviderUrl.searchParams.set("prompt", "login");

  return Response.redirect(authProviderUrl.toString(), 302);
}

/**
 * Callback handler - validate auth provider token and issue our token
 *
 * To swap auth providers:
 * 1. Update the token exchange fetch URL to your provider's token endpoint
 * 2. Adjust the request body format to match your provider
 * 3. Update verifyUserAccess if your provider has different user claim formats
 */
export async function handleCallback(
  request: Request,
  env: Env,
  baseUrl: string
): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (!code || !state) {
    return new Response("Missing authorization code or state", { status: 400 });
  }

  // Retrieve original OAuth request from KV
  const storedState = await env.OAUTH_STATE_KV.get(`state:${state}`);
  if (!storedState) {
    return new Response("Invalid or expired state", { status: 400 });
  }

  const originalParams: OAuthState = JSON.parse(storedState);

  // Exchange auth provider code for access token
  // REPLACE THIS SECTION to use a different OAuth provider
  const tokenResponse = await fetch(`${env.KINDE_DOMAIN}/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(`${env.KINDE_CLIENT_ID}:${env.KINDE_CLIENT_SECRET}`)}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${baseUrl}/oauth/callback`,
    }),
  });

  if (!tokenResponse.ok) {
    const error = await tokenResponse.text();
    console.error("Token exchange failed:", error);
    return new Response("Failed to exchange code for token", { status: 500 });
  }

  const tokens = await tokenResponse.json() as any;

  // Verify user has permission
  const userCheck = await verifyUserAccess(tokens.access_token, env);
  if (!userCheck.allowed) {
    return new Response(`User not authorized: ${userCheck.reason}`, {
      status: 403
    });
  }

  // Generate our authorization code for MCP client
  const mcpCode = crypto.randomUUID();
  const authData: AuthorizationData = {
    kinde_token: tokens.access_token,
    kinde_refresh: tokens.refresh_token,
    code_challenge: originalParams.code_challenge,
    expires_at: Date.now() + 600000, // 10 minutes
    user_email: userCheck.email,
  };

  await env.OAUTH_STATE_KV.put(
    `code:${mcpCode}`,
    JSON.stringify(authData),
    { expirationTtl: 600 }
  );

  // Clean up state
  await env.OAUTH_STATE_KV.delete(`state:${state}`);

  // Redirect back to MCP client with our code
  const redirectUrl = new URL(originalParams.redirect_uri);
  redirectUrl.searchParams.set("code", mcpCode);
  redirectUrl.searchParams.set("state", originalParams.state);

  return Response.redirect(redirectUrl.toString(), 302);
}

/**
 * Token endpoint - exchange code for access token with PKCE verification
 */
export async function handleToken(
  request: Request,
  env: Env
): Promise<Response> {
  const body = await request.text();
  const params = new URLSearchParams(body);

  const grantType = params.get("grant_type");
  const code = params.get("code");
  const codeVerifier = params.get("code_verifier");

  if (grantType !== "authorization_code" || !code || !codeVerifier) {
    return new Response("Invalid token request", { status: 400 });
  }

  // Retrieve stored authorization
  const storedAuth = await env.OAUTH_STATE_KV.get(`code:${code}`);
  if (!storedAuth) {
    return new Response("Invalid or expired authorization code", { status: 400 });
  }

  const authData: AuthorizationData = JSON.parse(storedAuth);

  // Verify PKCE challenge
  const encoder = new TextEncoder();
  const data = encoder.encode(codeVerifier);
  const hash = await crypto.subtle.digest("SHA-256", data);
  const challenge = btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");

  if (challenge !== authData.code_challenge) {
    return new Response("Invalid code verifier", { status: 400 });
  }

  // Clean up used code
  await env.OAUTH_STATE_KV.delete(`code:${code}`);

  // Return tokens
  return new Response(JSON.stringify({
    access_token: authData.kinde_token,
    token_type: "Bearer",
    expires_in: 3600,
    refresh_token: authData.kinde_refresh,
    scope: "shopify:products:read shopify:products:write shopify:collections:read shopify:collections:write shopify:orders:read shopify:customers:read",
  }), {
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Verify user is in allowed list
 *
 * To swap auth providers:
 * Update this function to decode and verify tokens from your provider.
 * The token validation should happen via JWT verification in auth-middleware.ts
 */
async function verifyUserAccess(
  token: string,
  env: Env
): Promise<{ allowed: boolean; reason?: string; email?: string }> {
  // Decode JWT to get user claims (signature verified by Kinde)
  try {
    const [, payloadB64] = token.split(".");
    if (!payloadB64) {
      return { allowed: false, reason: "Invalid token format" };
    }

    const payload = JSON.parse(atob(payloadB64));
    const userEmail = payload.email;

    if (!userEmail) {
      return { allowed: false, reason: "No email in token" };
    }

    // Check if user email is in allowed list
    const allowedEmails = env.ALLOWED_USERS.split(",").map(e => e.trim().toLowerCase());

    if (!allowedEmails.includes(userEmail.toLowerCase())) {
      return {
        allowed: false,
        reason: `Email ${userEmail} not in allowed users list`
      };
    }

    return { allowed: true, email: userEmail };
  } catch (error) {
    console.error("Error verifying user access:", error);
    return { allowed: false, reason: "Failed to decode token" };
  }
}
