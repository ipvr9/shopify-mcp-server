#!/usr/bin/env node

/**
 * Local stdio-based MCP Server for Shopify
 *
 * Run this entry point for local development or Claude Desktop integration.
 * Uses stdio transport - requires SHOPIFY_ACCESS_TOKEN and MYSHOPIFY_DOMAIN env vars.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ShopifyClient } from "../ShopifyClient/ShopifyClient.js";
import { registerShopifyTools } from "../shared/shopify-tools.js";

const server = new McpServer({
  name: "shopify-tools",
  version: "2.0.0",
});

const SHOPIFY_ACCESS_TOKEN = process.env.SHOPIFY_ACCESS_TOKEN;
if (!SHOPIFY_ACCESS_TOKEN) {
  console.error(
    "Error: SHOPIFY_ACCESS_TOKEN environment variable is required"
  );
  process.exit(1);
}

const MYSHOPIFY_DOMAIN = process.env.MYSHOPIFY_DOMAIN;
if (!MYSHOPIFY_DOMAIN) {
  console.error("Error: MYSHOPIFY_DOMAIN environment variable is required");
  process.exit(1);
}

// Initialize ShopifyClient
const client = new ShopifyClient();

// Register all 25 Shopify tools
registerShopifyTools(server, client, {
  SHOPIFY_ACCESS_TOKEN,
  MYSHOPIFY_DOMAIN,
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Shopify MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});
