# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Important**: Any edits made to CLAUDE.md must also be applied identically to AGENTS.md (with the exception of the introductory explanation). Keep both files in sync.

## Project Overview

This is a multi-platform Model Context Protocol (MCP) server for Shopify Admin API (v2025-10):
- **Local Mode**: Traditional stdio-based MCP server for local Claude Desktop
- **Vercel Mode**: Next.js 16 App Router with `mcp-handler` for Poke.com compatibility
- **Workers Mode**: Cloudflare Workers with OAuth 2.1 and Kinde Auth

The codebase uses a unified architecture with shared tools across all platforms.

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

### Vercel Mode
```bash
# Run development server
npm run dev:vercel

# Build for production
next build

# Deploy to Vercel
vercel deploy
```

### Workers Mode
```bash
# Build for Cloudflare Workers
npm run build:workers

# Test locally with Wrangler
npm run dev:workers

# Deploy to Cloudflare
npm run deploy:workers

# Deploy dry run (validate without deploying)
npm run deploy:workers:dry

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

### Directory Structure
```
shopify-mcp-server/
├── src/
│   ├── local/                  # Local stdio entry point
│   │   └── index.ts
│   ├── shared/                 # Cross-platform shared code
│   │   ├── auth/
│   │   │   └── jwt-validator.ts  # Kinde JWT validation (jose)
│   │   └── shopify-tools.ts    # Tool registration for all platforms
│   ├── ShopifyClient/          # Core Shopify API client
│   │   ├── ShopifyClient.ts    # GraphQL API interactions
│   │   └── ShopifyClientPort.ts # Type definitions
│   └── workers/                # Cloudflare Workers implementation
│       ├── worker.ts           # Workers entry point
│       ├── oauth-provider.ts   # OAuth 2.1 with PKCE
│       ├── auth-middleware.ts  # JWT validation middleware
│       └── types.ts            # Workers environment types
├── app/                        # Next.js App Router (Vercel)
│   ├── api/
│   │   └── mcp/route.ts        # MCP endpoint with OAuth
│   ├── .well-known/
│   │   └── oauth-protected-resource/route.ts
│   ├── layout.tsx
│   └── page.tsx
├── config/                     # TypeScript configurations
│   ├── tsconfig.base.json
│   └── tsconfig.local.json
├── tsconfig.json               # Root config (Next.js)
├── tsconfig.workers.json       # Workers-specific config
├── next.config.mjs             # Next.js configuration
├── vercel.json                 # Vercel deployment config
└── wrangler.toml               # Cloudflare Workers config
```

### Shared Components
- **src/shared/shopify-tools.ts**: `registerShopifyTools()` function registers all 25 Shopify tools to any MCP server instance
- **src/shared/auth/jwt-validator.ts**: Cross-platform Kinde JWT validation using `jose` library
- **src/ShopifyClient/**: Core Shopify GraphQL API client shared by all modes

## Environment Configuration

### Local Mode
Create a `.env` file:
```env
SHOPIFY_ACCESS_TOKEN=your_shopify_admin_token
MYSHOPIFY_DOMAIN=your-store.myshopify.com
```

### Vercel Mode
Set in Vercel dashboard or `.env.local`:
```env
SHOPIFY_ACCESS_TOKEN=your_shopify_admin_token
MYSHOPIFY_DOMAIN=your-store.myshopify.com
KINDE_DOMAIN=https://your-business.kinde.com
KINDE_AUDIENCE=your_api_audience
ALLOWED_USERS=user1@example.com,user2@example.com  # Optional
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

Tools are registered via `registerShopifyTools()` in `src/shared/shopify-tools.ts`:
1. Parse and validate input using Zod schemas
2. Call appropriate ShopifyClient method
3. Format response data (products use custom formatters)
4. Return structured JSON responses

When adding new Shopify tools:
1. Add the tool to `src/shared/shopify-tools.ts`
2. Implement the API logic in `src/ShopifyClient/ShopifyClient.ts`
3. Define types in `src/ShopifyClient/ShopifyClientPort.ts`
4. All platforms automatically inherit the new tool

## GraphQL ID Formatting

The codebase automatically handles Shopify Global ID (GID) formatting. When implementing new features:
- Always prefix IDs with appropriate GID format (e.g., "gid://shopify/Product/123")
- The ShopifyClient includes helper methods for ID formatting

## Swapping OAuth Providers

Both Vercel and Workers modes support any OAuth 2.1 provider with PKCE and JWT:

1. **Update environment variables** to your provider's equivalents
2. **Modify `src/shared/auth/jwt-validator.ts`**:
   - Update JWKS URL to point to your provider's public keys
   - Adjust issuer and audience claims
3. **For Workers, also modify `src/workers/oauth-provider.ts`**:
   - Update token exchange fetch URLs
   - Adjust OAuth parameter names if needed
4. **Redeploy**: `vercel deploy` or `wrangler deploy`

Supported providers: Auth0, Okta, Supabase Auth, WorkOS, Clerk, or any OAuth 2.1 provider with RS256 JWT signatures.

## Key Files for Development

**Core shared logic:**
- `src/shared/shopify-tools.ts` - Tool registration (all platforms)
- `src/shared/auth/jwt-validator.ts` - JWT validation (Vercel + Workers)
- `src/ShopifyClient/ShopifyClient.ts` - Shopify API client
- `src/ShopifyClient/ShopifyClientPort.ts` - Type definitions

**Local mode:**
- `src/local/index.ts` - Entry point

**Vercel mode:**
- `app/api/mcp/route.ts` - MCP endpoint
- `app/.well-known/oauth-protected-resource/route.ts` - OAuth metadata
- `next.config.mjs` - Next.js config

**Workers mode:**
- `src/workers/worker.ts` - Workers entry point
- `src/workers/oauth-provider.ts` - Authorization flow
- `src/workers/auth-middleware.ts` - Token validation
- `wrangler.toml` - Configuration
