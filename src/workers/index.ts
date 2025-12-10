/**
 * Shopify MCP Server - Cloudflare Workers Entry Point
 *
 * This is the main entry point for the Cloudflare Workers deployment of the
 * Shopify MCP Server. It integrates the @cloudflare/workers-oauth-provider
 * library with Kinde authentication and the ShopifyMcp Durable Object.
 *
 * ARCHITECTURE OVERVIEW:
 * ======================
 *
 * This file wires together three main components:
 *
 * 1. **OAuth Provider** (@cloudflare/workers-oauth-provider)
 *    - Handles OAuth 2.1 authorization flow
 *    - Manages client registration
 *    - Issues and validates tokens
 *    - Routes to MCP endpoints after authentication
 *
 * 2. **Kinde Handler** (./kinde-handler.ts)
 *    - Integrates with Kinde Auth for user authentication
 *    - Handles /authorize, /callback routes
 *    - Verifies user authorization (ALLOWED_USERS)
 *    - Extracts user props (email, userId, name) for MCP sessions
 *
 * 3. **Shopify MCP** (./shopify-mcp.ts)
 *    - Cloudflare Durable Object that implements the MCP server
 *    - Provides 25 Shopify Admin API tools
 *    - Receives authenticated user props from OAuth flow
 *    - Handles MCP tool calls over Streamable-HTTP (/mcp) and SSE (/sse) protocols
 *
 * DEPLOYMENT:
 * ===========
 *
 * Build and deploy:
 *   npm run build       # Builds TypeScript to dist/
 *   npm run deploy      # Deploys to Cloudflare Workers
 *   npm run deploy:dry  # Validates without deploying
 *
 * Local development:
 *   npm run dev         # Starts wrangler dev server on port 8788
 *
 * CONFIGURATION:
 * ==============
 *
 * Required environment variables (set in wrangler.toml):
 *   KINDE_DOMAIN            - Kinde OAuth domain (e.g., "https://your-business.kinde.com")
 *   KINDE_AUDIENCE          - API audience identifier
 *   MYSHOPIFY_DOMAIN        - Shopify store domain (e.g., "your-store.myshopify.com")
 *
 * Required secrets (set via wrangler secret put):
 *   KINDE_CLIENT_ID         - Kinde OAuth client ID
 *   KINDE_CLIENT_SECRET     - Kinde OAuth client secret
 *   SHOPIFY_ACCESS_TOKEN    - Shopify Admin API access token
 *   ALLOWED_USERS           - Comma-separated list of authorized emails
 *   COOKIE_ENCRYPTION_KEY   - Cookie signing key (generate: openssl rand -hex 32)
 *
 * Required bindings:
 *   OAUTH_KV                - KV namespace for OAuth state (create: wrangler kv:namespace create "OAUTH_KV")
 *   MCP_OBJECT              - Durable Object binding for ShopifyMcp
 *
 * OAUTH FLOW:
 * ===========
 *
 * 1. Client initiates OAuth:
 *    GET /authorize?client_id=...&redirect_uri=...&scope=...
 *
 * 2. KindeHandler shows approval dialog (first time) or redirects to Kinde
 *    User authenticates with Kinde
 *
 * 3. Kinde redirects back:
 *    GET /callback?code=...&state=...
 *
 * 4. KindeHandler exchanges code for token, verifies user, completes authorization
 *    Client receives authorization code
 *
 * 5. Client exchanges code for access token:
 *    POST /token with authorization code
 *
 * 6. Client uses access token to call MCP endpoints:
 *    POST /mcp (Streamable-HTTP - recommended)
 *    GET /sse (Server-Sent Events - deprecated)
 *
 * MCP PROTOCOL ENDPOINTS:
 * =======================
 *
 * /mcp (Streamable-HTTP) - Modern MCP protocol [RECOMMENDED]
 *   - HTTP POST with JSON-RPC messages
 *   - Bidirectional communication via HTTP streams
 *   - Better error handling and reliability
 *   - Supported by Claude Desktop 0.7.0+
 *
 * /sse (Server-Sent Events) - Legacy MCP protocol [DEPRECATED]
 *   - Unidirectional server-to-client communication
 *   - Supported by older MCP clients
 *   - Will be removed in future versions
 *
 * SWAPPING OAUTH PROVIDERS:
 * ==========================
 *
 * To replace Kinde with another OAuth 2.1 provider (Auth0, Okta, Supabase, etc.):
 *
 * 1. Create a new handler file (e.g., auth0-handler.ts) based on kinde-handler.ts
 * 2. Update import below: import { Auth0Handler } from "./auth0-handler.js";
 * 3. Change defaultHandler: Auth0Handler as any
 * 4. Update environment variables in wrangler.toml
 * 5. Update secrets via wrangler secret put
 *
 * The architecture is designed to support any OAuth 2.1 provider with minimal changes.
 *
 * DURABLE OBJECT REGISTRATION:
 * =============================
 *
 * The ShopifyMcp class MUST be exported from this file for Wrangler to register
 * it as a Durable Object. This is required for the MCP session management.
 *
 * The export statement below makes the class available to the Workers runtime:
 *   export { ShopifyMcp } from "./shopify-mcp.js";
 *
 * Wrangler configuration (wrangler.toml):
 *   [[durable_objects.bindings]]
 *   name = "MCP_OBJECT"
 *   class_name = "ShopifyMcp"
 *   script_name = "shopify-mcp-server"
 *
 * TROUBLESHOOTING:
 * ================
 *
 * View live logs:
 *   wrangler tail
 *
 * Check OAuth state:
 *   wrangler kv:key list --namespace-id=<OAUTH_KV_ID>
 *   wrangler kv:key get <key> --namespace-id=<OAUTH_KV_ID>
 *
 * Verify secrets are set:
 *   wrangler secret list
 *
 * Test MCP functionality locally:
 *   npm run dev (starts on http://localhost:8788)
 *   Use MCP Inspector or Claude Desktop to test
 *
 * Common issues:
 * - "Class ShopifyMcp not found": Ensure ShopifyMcp is exported from this file
 * - "OAUTH_KV not found": Create KV namespace and update wrangler.toml
 * - "Access denied": Check ALLOWED_USERS contains user's email
 * - "Invalid token": Verify KINDE_CLIENT_ID and KINDE_CLIENT_SECRET are correct
 */

import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { ShopifyMcp } from "./shopify-mcp.js";
import { KindeHandler } from "./kinde-handler.js";

/**
 * Export ShopifyMcp for Durable Object registration
 *
 * This export is REQUIRED for Wrangler to register the ShopifyMcp class
 * as a Durable Object. Without this export, the Workers runtime will throw
 * an error: "Class ShopifyMcp not found in script shopify-mcp-server"
 *
 * The Durable Object binding in wrangler.toml references this class:
 *   [[durable_objects.bindings]]
 *   name = "MCP_OBJECT"
 *   class_name = "ShopifyMcp"  <-- Must match the exported class name
 */
export { ShopifyMcp } from "./shopify-mcp.js";

/**
 * OAuth Provider Configuration
 *
 * This is the default export that handles all incoming requests to the Worker.
 * It configures the @cloudflare/workers-oauth-provider with:
 *
 * - apiHandlers: Protected MCP endpoints that require OAuth authentication
 *   - /mcp: Streamable-HTTP protocol (recommended, modern)
 *   - /sse: Server-Sent Events protocol (deprecated, legacy support)
 *
 * - authorizeEndpoint: OAuth authorization endpoint
 *   Handles GET and POST requests for user authorization
 *   Shows approval dialog and redirects to Kinde
 *
 * - clientRegistrationEndpoint: OAuth client registration endpoint
 *   Allows MCP clients to dynamically register (optional)
 *
 * - tokenEndpoint: OAuth token exchange endpoint
 *   Exchanges authorization codes for access tokens
 *
 * - defaultHandler: Authentication provider (KindeHandler)
 *   Handles /authorize, /callback routes
 *   Integrates with Kinde for user authentication
 *   Enforces ALLOWED_USERS authorization
 *
 * The OAuth Provider automatically handles:
 * - Token issuance and validation
 * - PKCE (Proof Key for Code Exchange)
 * - Client credential management
 * - Authorization code flow
 * - Refresh token rotation (if enabled)
 *
 * All requests go through this provider, which:
 * 1. Routes OAuth endpoints to KindeHandler
 * 2. Validates tokens for MCP endpoints
 * 3. Creates/resumes Durable Object sessions
 * 4. Passes user props to ShopifyMcp instance
 */
export default new OAuthProvider({
  // Protected MCP endpoints (require OAuth authentication)
  apiHandlers: {
    // Modern Streamable-HTTP protocol (recommended)
    // Supports bidirectional communication over HTTP
    // Better error handling and connection management
    // Use this for new integrations
    "/mcp": ShopifyMcp.serve("/mcp"),

    // Legacy Server-Sent Events protocol (deprecated)
    // Unidirectional server-to-client communication
    // Kept for backwards compatibility
    // Will be removed in a future version
    "/sse": ShopifyMcp.serveSSE("/sse"),
  },

  // OAuth authorization endpoint
  // Handles the initial authorization request from clients
  // Shows approval dialog (first time) or redirects to Kinde
  authorizeEndpoint: "/authorize",

  // OAuth client registration endpoint
  // Allows MCP clients to dynamically register
  // Returns client_id and client_secret
  clientRegistrationEndpoint: "/register",

  // OAuth token exchange endpoint
  // Exchanges authorization codes for access tokens
  // Validates PKCE code_verifier
  // Issues JWT access tokens for MCP API access
  tokenEndpoint: "/token",

  // Default HTTP handler for non-OAuth routes
  // KindeHandler implements:
  // - GET /authorize: Show approval dialog or redirect to Kinde
  // - POST /authorize: Process approval and redirect to Kinde
  // - GET /callback: Handle Kinde callback, verify user, complete auth
  //
  // Type assertion (as any) is required because the OAuthProvider types
  // don't perfectly match the Hono app type. This is safe and follows
  // the pattern from the Cloudflare remote-mcp-github-oauth example.
  defaultHandler: KindeHandler as any,
});
