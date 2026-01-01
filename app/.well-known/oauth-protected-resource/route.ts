/**
 * OAuth Protected Resource Metadata Endpoint
 *
 * Exposes OAuth configuration for MCP clients as per RFC 9728.
 * This allows clients to discover how to authenticate with the server.
 *
 * Endpoint: /.well-known/oauth-protected-resource
 */

import { NextResponse } from "next/server";

export async function GET() {
  // Determine base URL from environment or request
  const baseUrl = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000";

  const kindeDomain = process.env.KINDE_DOMAIN;

  if (!kindeDomain) {
    return NextResponse.json(
      { error: "KINDE_DOMAIN environment variable not configured" },
      { status: 500 }
    );
  }

  // OAuth Protected Resource Metadata per RFC 9728
  return NextResponse.json({
    // The resource identifier (our MCP endpoint)
    resource: `${baseUrl}/api/mcp`,

    // Authorization servers that can issue valid tokens
    authorization_servers: [kindeDomain],

    // How bearer tokens are transmitted
    bearer_methods_supported: ["header"],

    // Documentation links (configurable via RESOURCE_DOCUMENTATION_URL env var)
    resource_documentation:
      process.env.RESOURCE_DOCUMENTATION_URL || "https://github.com/ipvr9/shopify-mcp-server",

    // Supported OAuth scopes for this resource
    scopes_supported: [
      "shopify:products:read",
      "shopify:products:write",
      "shopify:collections:read",
      "shopify:collections:write",
      "shopify:orders:read",
      "shopify:orders:write",
      "shopify:customers:read",
      "shopify:customers:write",
      "shopify:discounts:read",
      "shopify:discounts:write",
      "shopify:webhooks:read",
      "shopify:webhooks:write",
    ],
  });
}

// Handle CORS preflight requests
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}
