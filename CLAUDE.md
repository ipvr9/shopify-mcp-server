# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Important**: Any edits made to CLAUDE.md must also be applied identically to AGENTS.md (with the exception of the introductory explanation). Keep both files in sync.

## Project Overview

This is a dual-mode Model Context Protocol (MCP) server for Shopify Admin API (v2025-10):
- **Local Mode**: Traditional stdio-based MCP server for local Claude Desktop
- **Remote Mode**: OAuth 2.1 protected server deployable to Cloudflare Workers with Kinde Auth

The codebase is architected to support both deployment modes while maintaining a single source of truth for Shopify API interactions.

## Essential Commands

### Local Mode
```bash
# Build for local stdio-based MCP server
npm run build:local

# Run tests (uses experimental VM modules for ESM support)
npm test

# Run a specific test file
npx jest src/__tests__/ShopifyClient.test.ts

# Test MCP server functionality
node test-mcp.js
```

### Workers Mode
```bash
# Build for Cloudflare Workers
npm run build

# Test locally with Wrangler
npm run dev
# OR: wrangler dev

# Deploy to Cloudflare
npm run deploy
# OR: wrangler deploy

# Deploy dry run (validate without deploying)
npm run deploy:dry

# View live logs
wrangler tail

# Manage KV namespaces
wrangler kv:namespace create "OAUTH_STATE_KV"
wrangler kv:namespace list

# Manage secrets
wrangler secret put KINDE_CLIENT_ID
wrangler secret list
```

## Architecture

### Local Mode (src/)
- **src/index.ts**: Main stdio-based MCP server entry point. Registers 25 Shopify tools and manages server lifecycle.
- **src/ShopifyClient/ShopifyClient.ts**: Core client class (2726 lines) handling all Shopify GraphQL API interactions.
- **src/ShopifyClient/ShopifyClientPort.ts**: Type definitions and interfaces for Shopify data structures, errors, and GraphQL operations.

### Workers Mode (src/workers/)
- **src/workers/worker.ts**: Cloudflare Workers entry point with OAuth routing and protected MCP endpoints.
- **src/workers/oauth-provider.ts**: OAuth 2.1 with PKCE implementation for Kinde Auth (easily swappable).
- **src/workers/auth-middleware.ts**: JWT validation middleware using `jose` library.
- **src/workers/types.ts**: TypeScript interfaces for Workers environment bindings.
- **src/workers/graphql-fetch.ts**: Lightweight GraphQL client using native fetch (Workers-compatible).

### Shared Components
All Shopify API logic in ShopifyClient is shared between both modes. The server communicates with Shopify exclusively through GraphQL queries and mutations, formatting all IDs as Global IDs (GIDs) automatically.

## Environment Configuration

### Local Mode
Create a `.env` file:
```env
SHOPIFY_ACCESS_TOKEN=your_shopify_admin_token
MYSHOPIFY_DOMAIN=your-store.myshopify.com
```

### Workers Mode
Configure in `wrangler.toml` (non-sensitive) and via `wrangler secret put` (sensitive):

**wrangler.toml vars:**
- `KINDE_DOMAIN`: OAuth provider domain (e.g., "https://your-business.kinde.com")
- `KINDE_AUDIENCE`: API audience identifier
- `MYSHOPIFY_DOMAIN`: Store's myshopify.com domain

**Wrangler secrets:**
- `KINDE_CLIENT_ID`: OAuth client ID
- `KINDE_CLIENT_SECRET`: OAuth client secret
- `SHOPIFY_ACCESS_TOKEN`: Shopify Admin API token
- `ALLOWED_USERS`: Comma-separated list of authorized user emails

**KV Namespace:**
- `OAUTH_STATE_KV`: Stores temporary OAuth state (created via `wrangler kv:namespace create`)

## Error Handling Strategy

The codebase uses a structured error handling approach with custom error types:
- `ShopifyAuthorizationError`: Authentication/permission issues
- `ShopifyInputError`: Invalid input parameters
- `ShopifyRequestError`: API request failures
- `ShopifyPaymentError`: Payment-related errors
- Product variant specific errors for availability and not found cases

All GraphQL errors are parsed and categorized using helper functions in the ShopifyClientPort module.

## Testing Approach

Tests use Jest with ts-jest for TypeScript support. The test suite is located in `src/__tests__/` and focuses on the ShopifyClient functionality. Use the `--experimental-vm-modules` flag when running tests due to ESM module usage.

## MCP Tool Implementation Pattern

Each MCP tool follows this pattern in index.ts:
1. Parse and validate input using Zod schemas
2. Call appropriate ShopifyClient method
3. Format response data (products use custom formatters)
4. Return structured JSON responses

## GraphQL ID Formatting

The codebase automatically handles Shopify Global ID (GID) formatting. When implementing new features:
- Always prefix IDs with appropriate GID format (e.g., "gid://shopify/Product/123")
- The ShopifyClient includes helper methods for ID formatting

## Swapping OAuth Providers

The Workers mode is designed to support any OAuth 2.1 provider with PKCE and JWT. To swap Kinde for another provider:

1. **Update environment variables** in `wrangler.toml`:
   - Change `KINDE_DOMAIN`, `KINDE_CLIENT_ID`, etc. to your provider's equivalents

2. **Modify `src/workers/oauth-provider.ts`**:
   - Look for comments marked "REPLACE THIS SECTION" or "To swap auth providers"
   - Update token exchange fetch URLs (lines ~125-135)
   - Adjust OAuth parameter names if needed

3. **Modify `src/workers/auth-middleware.ts`**:
   - Update JWKS URL to point to your provider's public keys (line ~35)
   - Adjust issuer and audience claims to match your provider (lines ~40-42)

4. **Redeploy**: `wrangler deploy`

Supported providers: Auth0, Okta, Supabase Auth, WorkOS, Clerk, or any OAuth 2.1 provider with RS256 JWT signatures.

## Key Files for Development

When adding new Shopify tools:
- Add tool registration in `src/index.ts` (for local mode)
- Implement Shopify API logic in `src/ShopifyClient/ShopifyClient.ts`
- Define types in `src/ShopifyClient/ShopifyClientPort.ts`
- Workers mode will automatically inherit new tools once MCP integration is complete

When modifying OAuth behavior:
- `src/workers/oauth-provider.ts` - Authorization flow
- `src/workers/auth-middleware.ts` - Token validation
- `wrangler.toml` - Configuration and secrets