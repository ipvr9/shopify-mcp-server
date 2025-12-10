/**
 * Kinde Authentication Handler for Cloudflare OAuth Provider
 *
 * This handler integrates Kinde Auth with the Cloudflare Workers OAuth Provider
 * to provide secure authentication for the Shopify MCP Server.
 *
 * INTEGRATION GUIDE:
 * ==================
 *
 * To use this handler in your worker.ts, follow the pattern from the Cloudflare
 * remote-mcp-github-oauth example:
 *
 * 1. Import the handler:
 *    ```typescript
 *    import { KindeHandler } from "./kinde-handler.js";
 *    ```
 *
 * 2. Pass it as defaultHandler to OAuthProvider:
 *    ```typescript
 *    export default OAuthProvider({
 *      agents: {
 *        "/mcp": ShopifyMcp.serve("/mcp"),
 *        "/sse": ShopifyMcp.serveSSE("/sse"),
 *      },
 *      authorizeEndpoint: "/authorize",
 *      clientRegistrationEndpoint: "/register",
 *      defaultHandler: KindeHandler as any,
 *      tokenEndpoint: "/token",
 *    });
 *    ```
 *
 * 3. Set required environment variables in wrangler.toml:
 *    ```toml
 *    [vars]
 *    KINDE_DOMAIN = "https://your-business.kinde.com"
 *    KINDE_AUDIENCE = "https://shopify-mcp.workers.dev/api"
 *    MYSHOPIFY_DOMAIN = "your-store.myshopify.com"
 *    ```
 *
 * 4. Set required secrets via wrangler:
 *    ```bash
 *    wrangler secret put KINDE_CLIENT_ID
 *    wrangler secret put KINDE_CLIENT_SECRET
 *    wrangler secret put SHOPIFY_ACCESS_TOKEN
 *    wrangler secret put ALLOWED_USERS  # e.g., "user@example.com,admin@example.com"
 *    wrangler secret put COOKIE_ENCRYPTION_KEY  # generate with: openssl rand -hex 32
 *    ```
 *
 * 5. Configure Kinde OAuth Application:
 *    - Login to your Kinde dashboard
 *    - Create a new application (or use existing)
 *    - Set redirect URI to: https://your-worker.workers.dev/callback
 *    - Enable the following scopes: openid, profile, email
 *    - Copy Client ID and Client Secret for wrangler secrets
 *
 * AUTHENTICATION FLOW:
 * ====================
 *
 * 1. GET /authorize - Parse OAuth request, show approval dialog
 * 2. POST /authorize - User approves, redirect to Kinde
 * 3. GET /callback - Exchange code for token, verify user, complete authorization
 *
 * USER AUTHORIZATION:
 * ===================
 *
 * Only users whose email addresses are listed in the ALLOWED_USERS environment
 * variable will be granted access. The handler verifies the email claim in the
 * Kinde JWT token against this list during the /callback step.
 *
 * SWAPPING TO ANOTHER OAUTH PROVIDER:
 * ====================================
 *
 * This handler is designed for Kinde but can be adapted for other OAuth 2.1
 * providers (Auth0, Okta, Supabase, WorkOS, etc.) by:
 *
 * 1. Updating kinde-utils.ts:
 *    - Change token endpoint URL format
 *    - Adjust token response parsing if needed
 *
 * 2. Updating this file:
 *    - Modify JWT claim extraction (different providers use different claims)
 *    - Update authorization URL scopes if needed
 *    - Adjust user verification logic
 *
 * 3. Updating environment variables:
 *    - Rename KINDE_* vars to match your provider
 *    - Update types.ts and shopify-mcp.ts accordingly
 */

import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { Hono } from "hono";
import { decodeJwt } from "jose";
import { fetchUpstreamAuthToken, getUpstreamAuthorizeUrl } from "./kinde-utils.js";
import type { ShopifyMcpEnv, ShopifyMcpProps } from "./shopify-mcp.js";
import {
  clientIdAlreadyApproved,
  parseRedirectApproval,
  renderApprovalDialog,
} from "./workers-oauth-utils.js";

/**
 * Environment with OAUTH_PROVIDER binding
 */
type KindeEnv = ShopifyMcpEnv & {
  OAUTH_PROVIDER: OAuthHelpers;
  COOKIE_ENCRYPTION_KEY: string;
};

const app = new Hono<{ Bindings: KindeEnv }>();

/**
 * GET /authorize
 *
 * Handles the initial OAuth authorization request.
 * Shows an approval dialog if the client hasn't been approved before,
 * otherwise redirects directly to Kinde.
 */
app.get("/authorize", async (c) => {
  const oauthReqInfo = await c.env.OAUTH_PROVIDER.parseAuthRequest(c.req.raw);
  const { clientId } = oauthReqInfo;

  if (!clientId) {
    return c.text("Invalid request: missing client_id", 400);
  }

  // Check if client already approved (skip dialog)
  if (
    await clientIdAlreadyApproved(
      c.req.raw,
      oauthReqInfo.clientId,
      c.env.COOKIE_ENCRYPTION_KEY
    )
  ) {
    return redirectToKinde(c.req.raw, oauthReqInfo, c.env);
  }

  // Show approval dialog
  return renderApprovalDialog(c.req.raw, {
    client: await c.env.OAUTH_PROVIDER.lookupClient(clientId),
    server: {
      description: "Shopify Admin API MCP Server with OAuth 2.1 authentication via Kinde.",
      logo: "https://cdn.shopify.com/s/files/1/0070/7032/files/shopify-icon.png",
      name: "Shopify MCP Server",
    },
    state: { oauthReqInfo }, // Pass through to POST handler
  });
});

/**
 * POST /authorize
 *
 * Handles approval dialog form submission.
 * Validates the approval, sets approval cookie, and redirects to Kinde.
 */
app.post("/authorize", async (c) => {
  // Validates form submission, extracts state, and generates Set-Cookie headers
  const { state, headers } = await parseRedirectApproval(
    c.req.raw,
    c.env.COOKIE_ENCRYPTION_KEY
  );

  if (!state.oauthReqInfo) {
    return c.text("Invalid request: missing OAuth state", 400);
  }

  return redirectToKinde(c.req.raw, state.oauthReqInfo, c.env, headers);
});

/**
 * GET /callback
 *
 * OAuth Callback Endpoint - handles the callback from Kinde after user authentication.
 *
 * Steps:
 * 1. Extract OAuth state from query params
 * 2. Exchange authorization code for access token
 * 3. Decode JWT to extract user information (email, sub, name)
 * 4. Verify user email is in ALLOWED_USERS list
 * 5. Complete OAuth authorization with user props
 * 6. Redirect client back to their callback URL
 */
app.get("/callback", async (c) => {
  // Extract OAuth request info from state parameter
  const stateParam = c.req.query("state");
  if (!stateParam) {
    return c.text("Invalid callback: missing state parameter", 400);
  }

  let oauthReqInfo: AuthRequest;
  try {
    oauthReqInfo = JSON.parse(atob(stateParam)) as AuthRequest;
  } catch (error) {
    console.error("Failed to parse state parameter:", error);
    return c.text("Invalid callback: malformed state parameter", 400);
  }

  if (!oauthReqInfo.clientId) {
    return c.text("Invalid callback: missing client_id in state", 400);
  }

  // Exchange authorization code for access token
  const [accessToken, errResponse] = await fetchUpstreamAuthToken({
    client_id: c.env.KINDE_CLIENT_ID,
    client_secret: c.env.KINDE_CLIENT_SECRET,
    code: c.req.query("code"),
    redirect_uri: new URL("/callback", c.req.url).href,
    upstream_url: `${c.env.KINDE_DOMAIN}/oauth2/token`,
  });

  if (errResponse) {
    console.error("Token exchange failed");
    return errResponse;
  }

  // Decode JWT to extract user information
  // Kinde returns JWT tokens with user claims
  let userClaims: {
    sub: string;
    email?: string;
    given_name?: string;
    family_name?: string;
    name?: string;
  };

  try {
    userClaims = decodeJwt(accessToken);
  } catch (error) {
    console.error("Failed to decode JWT:", error);
    return c.text("Authentication failed: invalid token format", 500);
  }

  // Extract user information
  const userId = userClaims.sub;
  const email = userClaims.email;
  const name = userClaims.name ||
    (userClaims.given_name && userClaims.family_name
      ? `${userClaims.given_name} ${userClaims.family_name}`
      : userClaims.given_name || "User");

  // Verify email exists
  if (!email) {
    console.error("No email claim in JWT token");
    return c.text("Authentication failed: email not provided by Kinde", 403);
  }

  // Verify user is authorized
  const allowedUsers = c.env.ALLOWED_USERS.split(",").map(e => e.trim().toLowerCase());
  if (!allowedUsers.includes(email.toLowerCase())) {
    console.error(`Unauthorized user attempted access: ${email}`);
    return c.text(
      `Access denied: ${email} is not in the allowed users list. ` +
      `Please contact your administrator to request access.`,
      403
    );
  }

  console.log(`Authorized user: ${email} (${userId})`);

  // Complete OAuth authorization - this creates the token that will be
  // passed to the MCP server as ShopifyMcpProps
  const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
    metadata: {
      label: name || email, // Display name in client
    },
    // These props are passed to ShopifyMcp as this.props
    props: {
      email,
      userId,
      name,
    } as ShopifyMcpProps,
    request: oauthReqInfo,
    scope: oauthReqInfo.scope,
    userId: userId,
  });

  // Redirect back to the MCP client
  return Response.redirect(redirectTo);
});

/**
 * Helper: Redirect to Kinde for authentication
 *
 * Constructs the Kinde authorization URL with proper OAuth parameters
 * and redirects the user to Kinde's login page.
 */
function redirectToKinde(
  request: Request,
  oauthReqInfo: AuthRequest,
  env: KindeEnv,
  headers: Record<string, string> = {}
): Response {
  const redirectUrl = getUpstreamAuthorizeUrl({
    client_id: env.KINDE_CLIENT_ID,
    redirect_uri: new URL("/callback", request.url).href,
    scope: "openid profile email", // Kinde scopes for user info
    state: btoa(JSON.stringify(oauthReqInfo)), // Preserve OAuth state
    upstream_url: `${env.KINDE_DOMAIN}/oauth2/auth`,
  });

  return new Response(null, {
    headers: {
      ...headers,
      location: redirectUrl,
    },
    status: 302,
  });
}

export { app as KindeHandler };
