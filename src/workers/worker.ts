/**
 * Cloudflare Workers Entry Point for Shopify MCP Server
 *
 * This Worker provides:
 * - OAuth 2.1 authentication with Kinde (swappable)
 * - JWT-protected MCP endpoints
 * - All Shopify Admin API tools from the original server
 */

import {
  handleMetadata,
  handleRegister,
  handleAuthorize,
  handleCallback,
  handleToken,
} from "./oauth-provider.js";
import { requireAuth } from "./auth-middleware.js";
import { Env } from "./types.js";

// Import the MCP server logic - we'll create a wrapper
// For now, this is a placeholder that will connect to the existing index.ts logic
// In a production setup, you'd extract the tool definitions into a shared module

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const baseUrl = `${url.protocol}//${url.host}`;

    // CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    // OAuth endpoints (public)
    if (url.pathname === "/.well-known/oauth-protected-resource") {
      return handleMetadata(env, baseUrl);
    }

    if (url.pathname === "/oauth/register") {
      return handleRegister(request);
    }

    if (url.pathname === "/oauth/authorize") {
      return handleAuthorize(request, env, baseUrl);
    }

    if (url.pathname === "/oauth/callback") {
      return handleCallback(request, env, baseUrl);
    }

    if (url.pathname === "/oauth/token") {
      return handleToken(request, env);
    }

    // Health check endpoint (public)
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(JSON.stringify({
        status: "ok",
        service: "Shopify MCP Server",
        version: "2.0.0",
        oauth: {
          metadata: `${baseUrl}/.well-known/oauth-protected-resource`,
          register: `${baseUrl}/oauth/register`,
          authorize: `${baseUrl}/oauth/authorize`,
          token: `${baseUrl}/oauth/token`,
        },
      }), {
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    // MCP endpoints (protected)
    if (url.pathname === "/mcp" || url.pathname === "/sse") {
      // Validate JWT
      const authCheck = requireAuth(env);
      const authError = await authCheck(request);
      if (authError) return authError;

      // For now, return a placeholder
      // In production, this would connect to the MCP server implementation
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        error: {
          code: -32601,
          message: "MCP server implementation in progress. Please use local mode for now.",
        },
      }), {
        status: 501,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    // 404 for unknown routes
    return new Response("Not Found", { status: 404 });
  },
};
