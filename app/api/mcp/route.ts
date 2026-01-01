/**
 * Vercel MCP Route Handler
 *
 * Streamable HTTP endpoint for MCP server with Kinde OAuth authentication.
 * Endpoint: /api/mcp
 *
 * Security: Implements Origin validation per MCP Streamable HTTP spec (2025-03-26)
 * to prevent DNS rebinding attacks.
 */

import { createMcpHandler, withMcpAuth } from "mcp-handler";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { ShopifyClient } from "../../../src/ShopifyClient/ShopifyClient.js";
import { registerShopifyTools } from "../../../src/shared/shopify-tools.js";
import {
  validateKindeToken,
  extractBearerToken,
} from "../../../src/shared/auth/jwt-validator.js";

/**
 * Validate Origin header per MCP Streamable HTTP spec.
 * Prevents DNS rebinding attacks by checking Origin against allowed list.
 */
function validateOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");

  // No Origin header - allow (non-browser clients like CLI tools)
  if (!origin) {
    return true;
  }

  // Get allowed origins from environment (comma-separated)
  // If not set, default to allowing the same host
  const allowedOriginsEnv = process.env.ALLOWED_ORIGINS;

  if (allowedOriginsEnv) {
    const allowedOrigins = allowedOriginsEnv.split(",").map(o => o.trim().toLowerCase());
    return allowedOrigins.includes(origin.toLowerCase());
  }

  // Default: allow if Origin matches the request host (same-origin)
  const url = new URL(request.url);
  const hostOrigin = `${url.protocol}//${url.host}`;
  return origin.toLowerCase() === hostOrigin.toLowerCase();
}

/**
 * Wrapper that validates Origin before processing request
 */
function withOriginValidation(
  handler: (request: Request) => Promise<Response>
): (request: Request) => Promise<Response> {
  return async (request: Request) => {
    if (!validateOrigin(request)) {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: {
            code: -32600,
            message: "Invalid origin",
          },
        }),
        {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }
      );
    }
    return handler(request);
  };
}

// Create the base MCP handler with Shopify tools
const handler = createMcpHandler(
  (server, { authInfo }) => {
    // Get credentials from environment
    const shopifyToken = process.env.SHOPIFY_ACCESS_TOKEN;
    const shopifyDomain = process.env.MYSHOPIFY_DOMAIN;

    if (!shopifyToken || !shopifyDomain) {
      console.error(
        "Missing required environment variables: SHOPIFY_ACCESS_TOKEN or MYSHOPIFY_DOMAIN"
      );
      return;
    }

    // Initialize ShopifyClient and register all tools
    const client = new ShopifyClient();
    registerShopifyTools(server, client, {
      SHOPIFY_ACCESS_TOKEN: shopifyToken,
      MYSHOPIFY_DOMAIN: shopifyDomain,
    });

    // Log user info if authenticated
    if (authInfo) {
      console.log(`Authenticated user: ${authInfo.extra?.email || "unknown"}`);
    }
  },
  {
    capabilities: {
      tools: {},
    },
  },
  {
    // basePath should point to the directory containing the transport handler
    // Route at /api/mcp means basePath is /api (mcp-handler derives endpoints from this)
    basePath: "/api",
  }
);

/**
 * Verify Kinde OAuth token
 * Returns AuthInfo if valid, undefined if invalid
 */
async function verifyToken(
  req: Request,
  bearerToken?: string
): Promise<AuthInfo | undefined> {
  if (!bearerToken) {
    return undefined;
  }

  const kindeDomain = process.env.KINDE_DOMAIN;
  const kindeAudience = process.env.KINDE_AUDIENCE;
  const allowedUsers = process.env.ALLOWED_USERS?.split(",").map((u) =>
    u.trim()
  );

  if (!kindeDomain || !kindeAudience) {
    console.error(
      "Missing Kinde configuration: KINDE_DOMAIN or KINDE_AUDIENCE"
    );
    return undefined;
  }

  const result = await validateKindeToken(bearerToken, {
    kindeDomain,
    kindeAudience,
    allowedUsers,
  });

  if (!result.valid) {
    console.error("Token validation failed:", result.error);
    return undefined;
  }

  return {
    token: bearerToken,
    scopes: ["shopify:*"],
    clientId: result.userId || "unknown",
    extra: {
      email: result.email,
      userId: result.userId,
      name: result.name,
    },
  };
}

// Wrap handler with OAuth authentication
const authHandler = withMcpAuth(handler, verifyToken, {
  required: true,
  requiredScopes: [],
  resourceMetadataPath: "/.well-known/oauth-protected-resource",
});

// Wrap with Origin validation per MCP spec, then export for Next.js App Router
const secureHandler = withOriginValidation(authHandler);
export const GET = secureHandler;
export const POST = secureHandler;
export const DELETE = secureHandler;
