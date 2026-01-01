# Deployment Guide

This Shopify MCP Server can run in two modes:

1. **Local Mode**: Traditional stdio-based MCP server for local Claude Desktop
2. **Remote Mode**: OAuth-protected server deployed to Cloudflare Workers

## Local Mode (Traditional)

### Prerequisites
- Node.js 18+ installed
- Shopify Admin API access token
- Your Shopify store's myshopify.com domain

### Setup

1. **Clone and install dependencies:**
   ```bash
   npm install
   ```

2. **Create `.env` file:**
   ```env
   SHOPIFY_ACCESS_TOKEN=your_access_token_here
   MYSHOPIFY_DOMAIN=your-store.myshopify.com
   ```

3. **Build the project:**
   ```bash
   npm run build:local
   ```

4. **Configure Claude Desktop:**

   Edit your `claude_desktop_config.json`:
   ```json
   {
     "mcpServers": {
       "shopify": {
         "command": "node",
         "args": ["/absolute/path/to/shopify-mcp-server/build/local/index.js"],
         "env": {
           "SHOPIFY_ACCESS_TOKEN": "your_access_token",
           "MYSHOPIFY_DOMAIN": "your-store.myshopify.com"
         }
       }
     }
   }
   ```

5. **Restart Claude Desktop**

## Remote Mode (Cloudflare Workers with OAuth)

### Prerequisites
- Cloudflare account with Workers enabled
- Kinde account (or another OAuth 2.1 provider)
- Shopify Admin API access token
- Wrangler CLI installed: `npm install -g wrangler`

### Step 1: Configure Kinde Auth

1. Go to [Kinde Dashboard](https://app.kinde.com)
2. Create a **Machine to Machine (M2M)** application
3. Name it "Shopify MCP Server"
4. Note these values:
   - **Domain**: `https://your-business.kinde.com`
   - **Client ID**: In app details
   - **Client Secret**: In app details
   - **Audience**: Create custom: `https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev/api`

5. Configure **Allowed callback URLs**:
   - Development: `http://localhost:8787/oauth/callback`
   - Production: `https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev/oauth/callback`

6. Configure **Allowed logout redirect URLs**:
   - Development: `http://localhost:8787`
   - Production: `https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev`

7. Under **APIs** section, enable your custom audience

### Step 2: Create KV Namespaces

```bash
# Production namespace
wrangler kv:namespace create "OAUTH_KV"

# Preview namespace for development
wrangler kv:namespace create "OAUTH_KV" --preview
```

Copy the returned IDs into `wrangler.toml`:
```toml
[[kv_namespaces]]
binding = "OAUTH_KV"
id = "your_production_id_here"
preview_id = "your_preview_id_here"
```

### Step 3: Configure wrangler.toml

Edit `wrangler.toml` and update the `[vars]` section:

```toml
[vars]
KINDE_DOMAIN = "https://your-business.kinde.com"
KINDE_AUDIENCE = "https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev/api"
MYSHOPIFY_DOMAIN = "your-store.myshopify.com"
```

### Step 4: Set Secrets

**IMPORTANT**: Never commit secrets to git. Use Wrangler CLI:

```bash
# Kinde credentials
wrangler secret put KINDE_CLIENT_ID
# Paste your Kinde client ID when prompted

wrangler secret put KINDE_CLIENT_SECRET
# Paste your Kinde client secret when prompted

# Shopify credentials
wrangler secret put SHOPIFY_ACCESS_TOKEN
# Paste your Shopify admin API token when prompted

# Allowed users (comma-separated emails)
wrangler secret put ALLOWED_USERS
# Paste: user1@example.com,user2@example.com
```

### Step 5: Deploy

```bash
# Test locally first
wrangler dev

# Deploy to production
wrangler deploy
```

Your MCP server will be available at:
`https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev`

### Step 6: Connect MCP Client

In Claude Desktop config:
```json
{
  "mcpServers": {
    "shopify": {
      "url": "https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev/mcp",
      "authorization": {
        "type": "oauth2",
        "authorization_url": "https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev/oauth/authorize",
        "token_url": "https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev/oauth/token"
      }
    }
  }
}
```

## Swapping OAuth Providers

To use a different OAuth provider instead of Kinde:

1. **Update environment variables** in `wrangler.toml`:
   - Replace `KINDE_DOMAIN` with your provider's domain
   - Replace `KINDE_AUDIENCE` with your API identifier
   - Update secret names if needed

2. **Update `src/workers/oauth-provider.ts`**:
   - Find sections marked "REPLACE THIS SECTION"
   - Update token exchange URLs
   - Adjust parameter names to match your provider's OAuth spec

3. **Update `src/workers/auth-middleware.ts`**:
   - Update JWKS URL to your provider's public keys endpoint
   - Adjust issuer/audience claims

4. **Redeploy**:
   ```bash
   wrangler deploy
   ```

## Testing Your Deployment

### Test OAuth Flow
```bash
curl https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev/.well-known/oauth-protected-resource
```

Should return OAuth metadata JSON.

### Test Health Check
```bash
curl https://shopify-mcp.YOUR_SUBDOMAIN.workers.dev/health
```

Should return status and endpoint information.

## Troubleshooting

### "Invalid or expired state" error
- KV namespace not properly configured
- Check `wrangler.toml` KV namespace IDs for `OAUTH_KV` binding
- Verify KV namespace exists: `wrangler kv:namespace list`

### "User not authorized" error
- Check `ALLOWED_USERS` secret includes the user's email
- Verify email matches exactly (case-insensitive)
- Check Kinde custom properties if configured

### JWT verification failed
- Verify `KINDE_DOMAIN` points to your actual Kinde domain
- Check `KINDE_AUDIENCE` matches your API identifier in Kinde
- Ensure Kinde app is properly configured

### Shopify API errors
- Verify `SHOPIFY_ACCESS_TOKEN` is valid
- Check `MYSHOPIFY_DOMAIN` is correct (include `.myshopify.com`)
- Ensure Shopify app has required scopes

## Security Best Practices

1. **Never commit secrets** - Use Wrangler secrets only
2. **Limit allowed users** - Keep `ALLOWED_USERS` list minimal
3. **Monitor logs** - Use `wrangler tail` to watch for suspicious activity
4. **Rotate tokens** - Regularly rotate Shopify and OAuth credentials
5. **Use custom domain** - Add your own domain in production
6. **Enable WAF** - Use Cloudflare WAF rules for additional protection

## Monitoring

View real-time logs:
```bash
wrangler tail
```

View metrics in Cloudflare Dashboard:
- Workers > YOUR_WORKER > Metrics
- Look for request rates, errors, CPU time

## Updating

```bash
# Pull latest changes
git pull origin main

# Install any new dependencies
npm install

# Redeploy
wrangler deploy
```
