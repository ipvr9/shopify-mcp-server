/**
 * Shopify MCP Durable Object
 *
 * This file implements a Durable Object-based MCP server for Shopify Admin API.
 * It extends McpAgent from the agents package and provides all 25 Shopify tools.
 *
 * Usage:
 * - Deployed as a Cloudflare Durable Object
 * - Protected by OAuth 2.1 authentication
 * - Provides MCP tools for Shopify operations
 */

import { McpAgent } from "agents/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ShopifyClient } from "../ShopifyClient/ShopifyClient.js";
import {
  CreateBasicDiscountCodeInput,
  CreateDraftOrderPayload,
  ShopifyWebhookTopic,
  ProductNode,
  ShopifyOrderGraphql,
} from "../ShopifyClient/ShopifyClientPort.js";

/**
 * Props interface for authentication context
 * These props are passed when the agent is started and provide user context
 * Extends Record<string, unknown> to satisfy McpAgent constraints
 */
export interface ShopifyMcpProps extends Record<string, unknown> {
  email: string;
  userId: string;
  name?: string;
}

/**
 * Environment bindings interface
 * Maps to Cloudflare Workers environment variables and bindings
 */
export interface ShopifyMcpEnv {
  SHOPIFY_ACCESS_TOKEN: string;
  MYSHOPIFY_DOMAIN: string;
  OAUTH_STATE_KV: KVNamespace;
  KINDE_DOMAIN: string;
  KINDE_CLIENT_ID: string;
  KINDE_CLIENT_SECRET: string;
  KINDE_AUDIENCE: string;
  ALLOWED_USERS: string;
  COOKIE_ENCRYPTION_KEY: string;
}

/**
 * Shopify MCP Durable Object
 * Extends McpAgent to provide Shopify Admin API tools via MCP protocol
 */
export class ShopifyMcp extends McpAgent<ShopifyMcpEnv, unknown, ShopifyMcpProps> {
  private client: ShopifyClient;
  private mcpServer: McpServer;

  constructor(state: DurableObjectState, env: ShopifyMcpEnv) {
    super(state, env);
    this.client = new ShopifyClient();
    this.mcpServer = new McpServer({
      name: "Shopify MCP Server",
      version: "2.0.0",
    });
  }

  /**
   * Required by McpAgent - returns the MCP server instance
   */
  get server(): McpServer {
    return this.mcpServer;
  }

  /**
   * Initialize the MCP server and register all 25 Shopify tools
   * Called when the Durable Object is first created or restarted
   */
  async init(): Promise<void> {
    // Register all tools by category
    this.registerProductTools();
    this.registerCustomerTools();
    this.registerOrderTools();
    this.registerDiscountTools();
    this.registerDraftOrderTools();
    this.registerCollectionTools();
    this.registerShopTools();
    this.registerWebhookTools();
    this.registerProductManagementTools();
  }

  // Utility functions

  /**
   * Safely serialize responses avoiding circular references
   */
  private safeJsonStringify(obj: any): string {
    const seen = new Set();
    return JSON.stringify(obj, (key, value) => {
      if (typeof value === "object" && value !== null) {
        if (seen.has(value)) {
          return "[Circular Reference]";
        }
        seen.add(value);
      }
      return value;
    }, 2);
  }

  /**
   * Handle errors consistently
   */
  private handleError(
    defaultMessage: string,
    error: unknown
  ): {
    content: { type: "text"; text: string }[];
    isError: boolean;
  } {
    let errorMessage = defaultMessage;
    if (error instanceof Error) {
      errorMessage = `${defaultMessage}: ${error.message}`;
      console.error("Full error details:", error);
    } else {
      errorMessage = `${defaultMessage}: ${String(error)}`;
      console.error("Unknown error type:", error);
    }
    return {
      content: [{ type: "text", text: errorMessage }],
      isError: true,
    };
  }

  /**
   * Format product for display
   */
  private formatProduct(product: ProductNode): string {
    return `
  Product: ${product.title}
  description: ${product.description}
  handle: ${product.handle}
  variants: ${product.variants.edges
    .map(
      (variant) => `variant.title: ${variant.node.title}
    variant.id: ${variant.node.id}
    variant.price: ${variant.node.price}
    variant.sku: ${variant.node.sku}
    variant.inventoryPolicy: ${variant.node.inventoryPolicy}
    `
    )
    .join(", ")}
  `;
  }

  /**
   * Format order for display
   */
  private formatOrder(order: ShopifyOrderGraphql): string {
    return `
  Order: ${order.name} (${order.id})
  Created At: ${order.createdAt}
  Status: ${order.displayFinancialStatus || "N/A"}
  Email: ${order.email || "N/A"}
  Phone: ${order.phone || "N/A"}

  Total Price: ${order.totalPriceSet.shopMoney.amount} ${
      order.totalPriceSet.shopMoney.currencyCode
    }

  Customer: ${
    order.customer
      ? `
    ID: ${order.customer.id}
    Email: ${order.customer.email}`
      : "No customer information"
  }

  Shipping Address: ${
    order.shippingAddress
      ? `
    Province: ${order.shippingAddress.provinceCode || "N/A"}
    Country: ${order.shippingAddress.countryCode}`
      : "No shipping address"
  }

  Line Items: ${
    order.lineItems.nodes.length > 0
      ? order.lineItems.nodes
          .map(
            (item) => `
    Title: ${item.title}
    Quantity: ${item.quantity}
    Price: ${item.originalTotalSet.shopMoney.amount} ${
              item.originalTotalSet.shopMoney.currencyCode
            }
    Variant: ${
      item.variant
        ? `
      Title: ${item.variant.title}
      SKU: ${item.variant.sku || "N/A"}
      Price: ${item.variant.price}`
        : "No variant information"
    }`
          )
          .join("\n")
      : "No items"
  }
  `;
  }

  // Product Tools

  private registerProductTools(): void {
    this.mcpServer.tool(
      "get-products",
      "Fetches Shopify products with optional title filtering. Returns product details including variants, pricing, SKU, and inventory. Use for product searches, inventory checks, or catalog browsing. For collection-specific products, use get-products-by-collection instead.",
      {
        searchTitle: z
          .string()
          .optional()
          .describe("Optional. Partial title match (e.g., 'shirt' matches 'Blue Shirt'). Omit to return all products."),
        limit: z.number().min(1).max(250).describe("Required. Max products to return (1-250). Use 10-50 for faster responses."),
      },
      async ({ searchTitle, limit }) => {
        try {
          const products = await this.client.loadProducts(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            searchTitle ?? null,
            limit
          );
          const formattedProducts = products.products.map(p => this.formatProduct(p));
          return {
            content: [{ type: "text", text: formattedProducts.join("\n") }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve products data", error);
        }
      }
    );

    this.mcpServer.tool(
      "get-products-by-collection",
      "Fetches products from a specific collection by ID. Returns product details with variants and pricing. Use to browse collection contents or verify product assignments.",
      {
        collectionId: z
          .string()
          .describe("Required. Collection ID (accepts numeric or GID format: gid://shopify/Collection/123)."),
        limit: z
          .number()
          .optional()
          .default(10)
          .describe("Optional. Max products to return. Defaults to 10."),
      },
      async ({ collectionId, limit }) => {
        try {
          const products = await this.client.loadProductsByCollectionId(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            collectionId,
            limit
          );
          const formattedProducts = products.products.map(p => this.formatProduct(p));
          return {
            content: [{ type: "text", text: formattedProducts.join("\n") }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve products from collection", error);
        }
      }
    );

    this.mcpServer.tool(
      "get-products-by-ids",
      "Fetches specific products by IDs. More efficient than searching when you know exact product IDs. Returns full product details with variants.",
      {
        productIds: z
          .array(z.string())
          .describe("Required. Array of product IDs (accepts numeric or GID format). Max 250 IDs per request."),
      },
      async ({ productIds }) => {
        try {
          const products = await this.client.loadProductsByIds(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            productIds
          );
          const formattedProducts = products.products.map(p => this.formatProduct(p));
          return {
            content: [{ type: "text", text: formattedProducts.join("\n") }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve products by IDs", error);
        }
      }
    );

    this.mcpServer.tool(
      "get-variants-by-ids",
      "Fetches specific product variants by IDs. Returns variant details including parent product info, pricing, SKU, and inventory. Use for variant-specific operations.",
      {
        variantIds: z
          .array(z.string())
          .describe("Required. Array of variant IDs (accepts numeric or GID format). Max 250 IDs per request."),
      },
      async ({ variantIds }) => {
        try {
          const variants = await this.client.loadVariantsByIds(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            variantIds
          );
          const formattedVariants = variants.variants.map(variant =>
            `Variant: ${variant.title}\nID: ${variant.id}\nPrice: ${variant.price}\nSKU: ${variant.sku || 'N/A'}\nProduct: ${variant.product.title}`
          ).join('\n\n');
          return {
            content: [{ type: "text", text: formattedVariants }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve variants", error);
        }
      }
    );
  }

  // Customer Tools

  private registerCustomerTools(): void {
    this.mcpServer.tool(
      "get-customers",
      "Fetches customers with pagination. Returns customer data including contact info, addresses, tags, and order history. Use for customer lookups, segmentation, or data exports.",
      {
        limit: z.number().min(1).max(250).optional().describe("Optional. Max customers to return per page (1-250)."),
        next: z.string().optional().describe("Optional. Pagination cursor from previous response's pageInfo.endCursor to fetch next page. Check pageInfo.hasNextPage to determine if more results exist."),
      },
      async ({ limit, next }) => {
        try {
          const response = await this.client.loadCustomers(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            limit,
            next
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(response) }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve customers data", error);
        }
      }
    );

    this.mcpServer.tool(
      "tag-customer",
      "Adds tags to a customer for segmentation and organization. Tags are case-insensitive and automatically deduplicated. Use for customer categorization or workflow triggers.",
      {
        customerId: z.string().describe("Required. Customer ID (accepts numeric or GID format: gid://shopify/Customer/123)."),
        tags: z.array(z.string()).min(1).describe("Required. Array of tags to add. Existing tags are preserved. Use lowercase for consistency."),
      },
      async ({ customerId, tags }) => {
        try {
          const success = await this.client.tagCustomer(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            tags,
            customerId
          );
          return {
            content: [
              {
                type: "text",
                text: success
                  ? "Successfully tagged customer"
                  : "Failed to tag customer",
              },
            ],
          };
        } catch (error) {
          return this.handleError("Failed to tag customer", error);
        }
      }
    );
  }

  // Order Tools

  private registerOrderTools(): void {
    this.mcpServer.tool(
      "get-orders",
      "Fetches orders with advanced filtering, sorting, and pagination. Supports Shopify query syntax for complex filters. Returns order details including line items, customer, and financial status.",
      {
        first: z.number().min(1).max(250).optional().describe("Optional. Max orders to return (1-250). Defaults to 50."),
        after: z.string().optional().describe("Optional. Pagination cursor from pageInfo.endCursor to fetch next page. Check pageInfo.hasNextPage to determine if more results exist."),
        query: z.string().optional().describe("Optional. Shopify query syntax (e.g., 'financial_status:paid created_at:>2024-01-01'). Leave empty for all orders."),
        sortKey: z
          .enum([
            "PROCESSED_AT",
            "TOTAL_PRICE",
            "ID",
            "CREATED_AT",
            "UPDATED_AT",
            "ORDER_NUMBER",
          ])
          .optional()
          .describe("Optional. Field to sort by. Defaults to CREATED_AT."),
        reverse: z.boolean().optional().describe("Optional. If true, reverses sort order (descending). Defaults to false (ascending)."),
      },
      async ({ first, after, query, sortKey, reverse }) => {
        try {
          const response = await this.client.loadOrders(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            {
              first,
              after,
              query,
              sortKey,
              reverse,
            }
          );
          const formattedOrders = response.orders.map(o => this.formatOrder(o));
          return {
            content: [{ type: "text", text: formattedOrders.join("\n---\n") }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve orders data", error);
        }
      }
    );

    this.mcpServer.tool(
      "get-order",
      "Fetches a single order by ID. Returns complete order details including line items, customer info, shipping address, and financial status. Faster than get-orders when you know the specific order ID.",
      {
        orderId: z.string().describe("Required. Order ID (accepts numeric or GID format: gid://shopify/Order/123)."),
      },
      async ({ orderId }) => {
        try {
          const order = await this.client.loadOrder(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            { orderId }
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(order) }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve order", error);
        }
      }
    );
  }

  // Discount Tools

  private registerDiscountTools(): void {
    this.mcpServer.tool(
      "create-discount",
      "Creates a discount code customers can enter at checkout. Supports percentage or fixed amount discounts. Code becomes immediately active if startsAt is in the past. Use for promotions, customer rewards, or marketing campaigns.",
      {
        title: z.string().min(1).describe("Required. Internal title for the discount (not shown to customers)."),
        code: z.string().min(1).max(255).describe("Required. Code customers enter at checkout (e.g., 'SUMMER20'). Case-insensitive. Must be unique."),
        valueType: z
          .enum(["percentage", "fixed_amount"])
          .describe("Required. 'percentage' for percent off, 'fixed_amount' for dollar/currency off."),
        value: z
          .number()
          .min(0)
          .describe("Required. Discount value. For percentage: use decimal (0.20 = 20% off). For fixed_amount: use currency amount (10 = $10 off)."),
        startsAt: z.string().describe("Required. ISO 8601 datetime when discount becomes active (e.g., '2024-01-01T00:00:00Z')."),
        endsAt: z.string().optional().describe("Optional. ISO 8601 datetime when discount expires. Omit for no expiration."),
        appliesOncePerCustomer: z
          .boolean()
          .describe("Required. If true, each customer can use code only once. If false, unlimited uses per customer."),
      },
      async ({
        title,
        code,
        valueType,
        value,
        startsAt,
        endsAt,
        appliesOncePerCustomer,
      }) => {
        try {
          const discountInput: CreateBasicDiscountCodeInput = {
            title,
            code,
            valueType,
            value,
            startsAt,
            endsAt,
            includeCollectionIds: [],
            excludeCollectionIds: [],
            appliesOncePerCustomer,
            combinesWith: {
              productDiscounts: true,
              orderDiscounts: true,
              shippingDiscounts: true,
            },
          };
          const discount = await this.client.createBasicDiscountCode(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            discountInput
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(discount) }],
          };
        } catch (error) {
          return this.handleError("Failed to create discount", error);
        }
      }
    );
  }

  // Draft Order Tools

  private registerDraftOrderTools(): void {
    this.mcpServer.tool(
      "create-draft-order",
      "Creates a draft order that can be sent to customers for payment or converted to a full order. Use for custom orders, quotes, invoices, or assisted sales. Draft orders don't affect inventory until completed.",
      {
        lineItems: z
          .array(
            z.object({
              variantId: z.string().describe("Variant ID to add (accepts numeric or GID format)."),
              quantity: z.number().min(1).describe("Quantity to add."),
            })
          )
          .min(1)
          .describe("Required. Array of line items. At least one item required."),
        email: z.string().email().describe("Required. Customer email for order correspondence."),
        shippingAddress: z
          .object({
            address1: z.string().describe("Street address"),
            city: z.string().describe("City"),
            province: z.string().describe("State/province"),
            country: z.string().describe("Country name (e.g., 'United States')"),
            zip: z.string().describe("Postal/ZIP code"),
            firstName: z.string().describe("First name"),
            lastName: z.string().describe("Last name"),
            countryCode: z.string().describe("ISO 3166-1 alpha-2 country code (e.g., 'US', 'CA')"),
          })
          .describe("Required. Shipping address. Also used for billing unless specified separately."),
        note: z.string().optional().describe("Optional. Internal note visible to staff only."),
      },
      async ({ lineItems, email, shippingAddress, note }) => {
        try {
          const draftOrderData: CreateDraftOrderPayload = {
            lineItems,
            email,
            shippingAddress,
            billingAddress: shippingAddress,
            tags: "draft",
            note: note || "",
          };
          const draftOrder = await this.client.createDraftOrder(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            draftOrderData
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(draftOrder) }],
          };
        } catch (error) {
          return this.handleError("Failed to create draft order", error);
        }
      }
    );

    this.mcpServer.tool(
      "complete-draft-order",
      "Converts a draft order to a completed order. This finalizes the order, updates inventory, and marks it as paid if payment is confirmed. WARNING: Cannot be undone.",
      {
        draftOrderId: z.string().describe("Required. Draft order ID to complete (accepts numeric or GID format)."),
        variantId: z.string().describe("Required. Primary variant ID from the draft order (used for inventory allocation)."),
      },
      async ({ draftOrderId, variantId }) => {
        try {
          const completedOrder = await this.client.completeDraftOrder(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            draftOrderId,
            variantId
          );
          return {
            content: [
              { type: "text", text: this.safeJsonStringify(completedOrder) },
            ],
          };
        } catch (error) {
          return this.handleError("Failed to complete draft order", error);
        }
      }
    );
  }

  // Collection Tools

  private registerCollectionTools(): void {
    this.mcpServer.tool(
      "get-collections",
      "Fetches collections with optional name filtering. Returns collection details including title, description, handle, and product count. Use for collection browsing or finding collections by name. Supports pagination for large result sets.",
      {
        limit: z
          .number()
          .min(1)
          .max(250)
          .optional()
          .default(10)
          .describe("Optional. Max collections to return (1-250). Defaults to 10."),
        name: z.string().optional().describe("Optional. Filter by collection name (partial match supported). Omit to return all collections."),
      },
      async ({ limit, name }) => {
        try {
          const collections = await this.client.loadCollections(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            { limit, name }
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(collections) }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve collections", error);
        }
      }
    );
  }

  // Shop Tools

  private registerShopTools(): void {
    this.mcpServer.tool(
      "get-shop",
      "Fetches basic shop information including name, email, domain, currency, and timezone. Use for shop configuration checks or displaying store info.",
      {},
      async () => {
        try {
          const shop = await this.client.loadShop(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(shop) }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve shop details", error);
        }
      }
    );

    this.mcpServer.tool(
      "get-shop-details",
      "Fetches extended shop details including shipping countries, policies, contact info, and store configuration. More comprehensive than get-shop. Use for compliance, shipping setup, or detailed store info.",
      {},
      async () => {
        try {
          const shopDetails = await this.client.loadShopDetail(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(shopDetails) }],
          };
        } catch (error) {
          return this.handleError("Failed to retrieve extended shop details", error);
        }
      }
    );
  }

  // Webhook Tools

  private registerWebhookTools(): void {
    this.mcpServer.tool(
      "manage-webhook",
      "Manages webhook subscriptions for real-time event notifications. Use to subscribe to Shopify events (orders, products, etc.), check existing webhooks, or unsubscribe. Webhooks send POST requests to your callback URL.",
      {
        action: z
          .enum(["subscribe", "find", "unsubscribe"])
          .describe("Required. 'subscribe' creates new webhook, 'find' checks existing, 'unsubscribe' removes webhook."),
        callbackUrl: z.string().url().describe("Required. HTTPS URL where Shopify sends webhook POST requests. Must be publicly accessible."),
        topic: z
          .nativeEnum(ShopifyWebhookTopic)
          .describe("Required. Webhook event topic to subscribe to. Currently available: ORDERS_UPDATED (orders/updated). To add more topics, expand the ShopifyWebhookTopic enum in ShopifyClientPort.ts."),
        webhookId: z
          .string()
          .optional()
          .describe("Required for 'unsubscribe' action. Webhook ID to remove (from find or subscribe response)."),
      },
      async ({ action, callbackUrl, topic, webhookId }) => {
        try {
          switch (action) {
            case "subscribe": {
              const webhook = await this.client.subscribeWebhook(
                this.env.SHOPIFY_ACCESS_TOKEN,
                this.env.MYSHOPIFY_DOMAIN,
                callbackUrl,
                topic
              );
              return {
                content: [{ type: "text", text: this.safeJsonStringify(webhook) }],
              };
            }
            case "find": {
              const webhook = await this.client.findWebhookByTopicAndCallbackUrl(
                this.env.SHOPIFY_ACCESS_TOKEN,
                this.env.MYSHOPIFY_DOMAIN,
                callbackUrl,
                topic
              );
              return {
                content: [{ type: "text", text: this.safeJsonStringify(webhook) }],
              };
            }
            case "unsubscribe": {
              if (!webhookId) {
                throw new Error("webhookId is required for unsubscribe action");
              }
              await this.client.unsubscribeWebhook(
                this.env.SHOPIFY_ACCESS_TOKEN,
                this.env.MYSHOPIFY_DOMAIN,
                webhookId
              );
              return {
                content: [
                  { type: "text", text: "Webhook unsubscribed successfully" },
                ],
              };
            }
          }
        } catch (error) {
          return this.handleError("Failed to manage webhook", error);
        }
      }
    );
  }

  // Product Management Tools

  private registerProductManagementTools(): void {
    this.mcpServer.tool(
      "create-product",
      "Creates a new product with options and automatic default variant. Returns created product with GID. NOTE: Products are created without images. To add images: (1) ensure images are publicly accessible, (2) use create-product-media with direct URLs. To add variants: use create-product-variants-bulk after creation.",
      {
        title: z.string().min(1).describe("Required. Product title shown to customers."),
        descriptionHtml: z.string().optional().describe("Optional. Product description in HTML format."),
        vendor: z.string().optional().describe("Optional. Product vendor/brand name."),
        productType: z.string().optional().describe("Optional. Product category/type (e.g., 'Clothing', 'Electronics')."),
        handle: z.string().optional().describe("Optional. URL-friendly slug (e.g., 'blue-t-shirt'). Auto-generated from title if omitted."),
        status: z.enum(["ACTIVE", "ARCHIVED", "DRAFT"]).optional().default("DRAFT").describe("Optional. ACTIVE: visible in store, DRAFT: hidden (default for safety), ARCHIVED: removed from active catalog."),
        tags: z.array(z.string()).optional().describe("Optional. Array of tags for organization and filtering."),
        productOptions: z.array(z.object({
          name: z.string().describe("Option name (e.g., 'Size', 'Color')"),
          values: z.array(z.object({
            name: z.string().describe("Option value (e.g., 'Small', 'Blue')")
          }))
        })).optional().describe("Optional. Product options define variant structure (e.g., Size: Small/Medium/Large). Required before adding variants with create-product-variants-bulk."),
        metafields: z.array(z.object({
          key: z.string(),
          namespace: z.string(),
          value: z.string(),
          type: z.string()
        })).optional().describe("Optional. Custom metadata fields.")
      },
      async ({ title, descriptionHtml, vendor, productType, handle, status, tags, productOptions, metafields }) => {
        try {
          const product = await this.client.createProduct(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            {
              title,
              descriptionHtml,
              vendor,
              productType,
              handle,
              status,
              tags,
              productOptions,
              metafields
            }
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(product) }],
          };
        } catch (error) {
          return this.handleError("Failed to create product", error);
        }
      }
    );

    this.mcpServer.tool(
      "update-product",
      "Updates an existing product's metadata and settings. Does NOT modify variants (use update-product-variants-bulk for variants) or images (use create-product-media for images). Only updates the fields provided; omitted fields remain unchanged.",
      {
        id: z.string().describe("Required. Product ID to update (accepts numeric or GID format). Product must exist."),
        title: z.string().optional().describe("Optional. Product title."),
        descriptionHtml: z.string().optional().describe("Optional. Product description in HTML."),
        vendor: z.string().optional().describe("Optional. Product vendor/brand."),
        productType: z.string().optional().describe("Optional. Product category/type."),
        handle: z.string().optional().describe("Optional. URL-friendly slug."),
        status: z.enum(["ACTIVE", "ARCHIVED", "DRAFT"]).optional().describe("Optional. ACTIVE: make visible in store, DRAFT: hide from customers, ARCHIVED: remove from catalog but preserve data."),
        tags: z.array(z.string()).optional().describe("Optional. Product tags (replaces existing tags, does not merge)."),
        metafields: z.array(z.object({
          key: z.string(),
          namespace: z.string(),
          value: z.string(),
          type: z.string()
        })).optional().describe("Optional. Custom metadata fields.")
      },
      async ({ id, title, descriptionHtml, vendor, productType, handle, status, tags, metafields }) => {
        try {
          const product = await this.client.updateProduct(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            {
              id,
              title,
              descriptionHtml,
              vendor,
              productType,
              handle,
              status,
              tags,
              metafields
            }
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(product) }],
          };
        } catch (error) {
          return this.handleError("Failed to update product", error);
        }
      }
    );

    this.mcpServer.tool(
      "create-product-variants-bulk",
      "Creates multiple variants for an existing product in a single operation. More efficient than creating variants one-by-one. Product options must be set during product creation (productOptions) before adding variants.",
      {
        productId: z.string().describe("Required. Product ID to add variants to (accepts numeric or GID format)."),
        variants: z.array(z.object({
          optionValues: z.array(z.object({
            optionName: z.string().describe("Option name (must match product's productOptions, e.g., 'Size')"),
            name: z.string().describe("Option value (e.g., 'Large', 'Blue')")
          })).optional().describe("Optional. Option values for this variant. Must match product's defined options."),
          price: z.string().optional().describe("Optional. Variant price as string (e.g., '29.99'). Inherits product price if omitted."),
          compareAtPrice: z.string().optional().describe("Optional. Original price for showing discounts (e.g., '39.99')."),
          barcode: z.string().optional().describe("Optional. Product barcode/UPC."),
          inventoryPolicy: z.enum(["DENY", "CONTINUE"]).optional().describe("Optional. DENY: prevent overselling (default), CONTINUE: allow negative inventory."),
          inventoryManagement: z.enum(["SHOPIFY", "NOT_MANAGED"]).optional().describe("Optional. SHOPIFY: track inventory (default), NOT_MANAGED: no inventory tracking."),
          inventoryQuantity: z.number().optional().describe("Optional. Initial inventory quantity. Defaults to 0."),
          sku: z.string().optional().describe("Optional. Stock Keeping Unit for inventory tracking."),
          weight: z.number().optional().describe("Optional. Product weight as number."),
          weightUnit: z.enum(["GRAMS", "KILOGRAMS", "OUNCES", "POUNDS"]).optional().describe("Optional. Weight unit. Required if weight is provided."),
          requiresShipping: z.boolean().optional().describe("Optional. Whether variant requires shipping. Defaults to true."),
          metafields: z.array(z.object({
            key: z.string(),
            namespace: z.string(),
            value: z.string(),
            type: z.string()
          })).optional().describe("Optional. Variant-specific metadata.")
        })).min(1).max(100).describe("Required. Array of variants to create. Max 100 variants per request.")
      },
      async ({ productId, variants }) => {
        try {
          const result = await this.client.createProductVariantsBulk(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            productId,
            variants
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(result) }],
          };
        } catch (error) {
          return this.handleError("Failed to create product variants", error);
        }
      }
    );

    this.mcpServer.tool(
      "update-product-variants-bulk",
      "Updates multiple existing variants in a single operation. More efficient than updating variants individually. Only updates the fields provided per variant; omitted fields remain unchanged.",
      {
        productId: z.string().describe("Required. Product ID containing the variants (for validation)."),
        variants: z.array(z.object({
          id: z.string().describe("Required. Variant ID to update (must exist)."),
          optionValues: z.array(z.object({
            optionName: z.string().describe("Option name matching product options"),
            name: z.string().describe("Option value")
          })).optional().describe("Optional. Update option values."),
          price: z.string().optional().describe("Optional. Update price (e.g., '29.99')."),
          compareAtPrice: z.string().optional().describe("Optional. Update compare-at price."),
          barcode: z.string().optional().describe("Optional. Update barcode."),
          inventoryPolicy: z.enum(["DENY", "CONTINUE"]).optional().describe("Optional. DENY: prevent overselling, CONTINUE: allow negative inventory."),
          inventoryManagement: z.enum(["SHOPIFY", "NOT_MANAGED"]).optional().describe("Optional. SHOPIFY: track inventory, NOT_MANAGED: no tracking."),
          inventoryQuantity: z.number().optional().describe("Optional. Update inventory quantity."),
          sku: z.string().optional().describe("Optional. Update SKU."),
          weight: z.number().optional().describe("Optional. Update weight."),
          weightUnit: z.enum(["GRAMS", "KILOGRAMS", "OUNCES", "POUNDS"]).optional().describe("Optional. Update weight unit."),
          requiresShipping: z.boolean().optional().describe("Optional. Update shipping requirement."),
          metafields: z.array(z.object({
            key: z.string(),
            namespace: z.string(),
            value: z.string(),
            type: z.string()
          })).optional().describe("Optional. Update variant metadata.")
        })).min(1).max(100).describe("Required. Array of variants to update. Max 100 per request.")
      },
      async ({ productId, variants }) => {
        try {
          const result = await this.client.updateProductVariantsBulk(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            productId,
            variants
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(result) }],
          };
        } catch (error) {
          return this.handleError("Failed to update product variants", error);
        }
      }
    );

    this.mcpServer.tool(
      "delete-product-variants-bulk",
      "Deletes multiple variants from a product. Use cautiously as this is irreversible and may affect active orders. WARNING: Cannot delete the last variant - products must have at least one variant.",
      {
        productId: z.string().describe("Required. Product ID containing the variants (for validation)."),
        variantIds: z.array(z.string()).min(1).describe("Required. Array of variant IDs to delete. Cannot delete the last remaining variant.")
      },
      async ({ productId, variantIds }) => {
        try {
          const result = await this.client.deleteProductVariantsBulk(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            productId,
            variantIds
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(result) }],
          };
        } catch (error) {
          return this.handleError("Failed to delete product variants", error);
        }
      }
    );

    this.mcpServer.tool(
      "create-staged-uploads",
      "Step 1 of 2-step media upload process. Generates temporary upload URLs for media files. After uploading files to the returned URLs, use create-product-media to attach them to products. URLs expire after 24 hours. NOTE: This is typically NOT needed - see create-product-media for simpler direct URL approach.",
      {
        uploads: z.array(z.object({
          filename: z.string().describe("Filename with extension (e.g., 'product-image.jpg')"),
          mimeType: z.string().describe("MIME type. Images: 'image/jpeg', 'image/png', 'image/gif', 'image/webp'. Videos: 'video/mp4', 'video/quicktime'."),
          httpMethod: z.literal("POST").describe("Always 'POST' for Shopify staged uploads."),
          resource: z.enum(["IMAGE", "VIDEO", "MODEL_3D"]).describe("Media type. IMAGE for photos, VIDEO for clips, MODEL_3D for 3D models."),
          fileSize: z.string().optional().describe("Required for VIDEO and MODEL_3D. File size in bytes as string (e.g., '5242880' for 5MB).")
        })).min(1).max(25).describe("Array of upload requests. Max 25 files per request. Uploaded files must match declared size and MIME type.")
      },
      async ({ uploads }) => {
        try {
          const result = await this.client.createStagedUploads(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            uploads
          );

          // Format as simple text instead of JSON to avoid circular references
          let formattedResult = "Staged Upload Results:\n\n";

          if (result.stagedTargets && result.stagedTargets.length > 0) {
            result.stagedTargets.forEach((target, index) => {
              formattedResult += `Target ${index + 1}:\n`;
              formattedResult += `  Upload URL: ${target.url}\n`;
              formattedResult += `  Resource URL: ${target.resourceUrl}\n`;
              formattedResult += `  Parameters: ${target.parameters?.length || 0} parameters\n\n`;
            });
          }

          if (result.userErrors && result.userErrors.length > 0) {
            formattedResult += "Errors:\n";
            result.userErrors.forEach(error => {
              formattedResult += `  - ${error.message}\n`;
            });
          }

          return {
            content: [{ type: "text", text: formattedResult }],
          };
        } catch (error) {
          return this.handleError("Failed to create staged uploads", error);
        }
      }
    );

    this.mcpServer.tool(
      "create-product-media",
      "Attaches media to a product. SIMPLEST APPROACH: Provide any publicly accessible direct image URL - Shopify will fetch and host it automatically. Alternative: Use staged upload URLs from create-staged-uploads. DEPLOYMENT NOTE: When running on Cloudflare Workers (remote deployment), AI agents cannot access local files. Images must be publicly accessible via URL. GOOGLE DRIVE: If user provides a Google Drive share URL (e.g., https://drive.google.com/file/d/ABC123xyz/view), convert it to download URL: https://drive.usercontent.google.com/uc?id=ABC123xyz&export=download. Extract the file ID from the share URL and reconstruct. ONEDRIVE: If user provides OneDrive/SharePoint share URL (e.g., https://example.sharepoint.com/:i:/p/user/ABC123), instruct them to click the info (i) button in the GUI and copy the 'View original' link which provides the direct file URL (e.g., https://example.sharepoint.com/personal/user_example_com/Documents/image.png). FILE SIZE LIMITS: Images max 20MB, Videos max 1GB.",
      {
        productId: z.string().describe("Required. Product ID to attach media to (accepts numeric or GID format)."),
        media: z.array(z.object({
          alt: z.string().optional().describe("Optional. Alt text for accessibility and SEO (highly recommended for images)."),
          mediaContentType: z.enum(["IMAGE", "VIDEO", "EXTERNAL_VIDEO", "MODEL_3D"]).describe("Required. Media type. Use IMAGE for photos (most common)."),
          originalSource: z.string().url().describe("Required. Publicly accessible direct image URL. WORKS: Direct URLs (https://example.com/image.jpg), Notion public images (https://s3.us-west-2.amazonaws.com/...), Imgur (https://i.imgur.com/...), Cloudinary, ImageKit. GOOGLE DRIVE: Convert share URL (https://drive.google.com/file/d/FILE_ID/view) to download URL (https://drive.usercontent.google.com/uc?id=FILE_ID&export=download). ONEDRIVE: Must use 'View original' direct file link from SharePoint (https://domain.sharepoint.com/personal/user/Documents/file.png), not the share link. DOES NOT WORK: Google Drive/OneDrive share links without conversion, URLs requiring authentication, localhost/private networks.")
        })).min(1).max(25).describe("Array of media to attach. Max 25 media items per request. First item becomes the featured/primary image.")
      },
      async ({ productId, media }) => {
        try {
          const result = await this.client.createProductMedia(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            productId,
            media
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(result) }],
          };
        } catch (error) {
          return this.handleError("Failed to create product media", error);
        }
      }
    );

    this.mcpServer.tool(
      "set-metafields",
      "Creates or updates metafields (custom data) on products, variants, collections, customers, or orders. Metafields store additional data not available in standard Shopify fields. Use for custom attributes, integrations, or app-specific data. NOTE: Metafield types must be defined in Shopify admin first, or use 'single_line_text_field' for broad compatibility.",
      {
        metafields: z.array(z.object({
          key: z.string().describe("Required. Metafield key (e.g., 'care_instructions'). Use lowercase with underscores."),
          namespace: z.string().describe("Required. Namespace for organization (e.g., 'custom', 'app_name'). Use lowercase with underscores."),
          ownerId: z.string().describe("Required. GID of the resource (product, variant, collection, etc.) that owns this metafield."),
          type: z.string().describe("Required. Metafield type. Common: 'single_line_text_field', 'multi_line_text_field', 'number_integer', 'number_decimal', 'json', 'url', 'date', 'date_time', 'boolean', 'color', 'weight', 'volume', 'dimension', 'rating', 'file_reference', 'list.single_line_text_field'."),
          value: z.string().describe("Required. Metafield value as string. For complex types (json, lists), use JSON.stringify().")
        })).min(1).max(25).describe("Array of metafields to set. Max 25 per request. Existing metafields with same namespace+key are updated.")
      },
      async ({ metafields }) => {
        try {
          const result = await this.client.setMetafields(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            metafields
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(result) }],
          };
        } catch (error) {
          return this.handleError("Failed to set metafields", error);
        }
      }
    );

    this.mcpServer.tool(
      "create-collection",
      "Creates a manual or smart (automated) collection. Manual collections use explicit product lists (use get-products to find product IDs). Smart collections use rules to automatically include products matching conditions. Returns created collection with GID. NOTE: Cannot specify both 'products' and 'ruleSet' - use products for manual collections OR ruleSet for smart collections.",
      {
        title: z.string().min(1).describe("Required. Collection title shown to customers."),
        descriptionHtml: z.string().optional().describe("Optional. HTML description shown on collection page. Use for SEO and customer info."),
        handle: z.string().optional().describe("Optional. URL-friendly slug (e.g., 'summer-sale'). Auto-generated from title if omitted."),
        products: z.array(z.string()).optional().describe("Optional. Array of product IDs to include (manual collection). Omit for smart collections (use ruleSet instead)."),
        ruleSet: z.object({
          appliedDisjunctively: z.boolean().describe("If true, products match ANY rule (OR logic). If false, products must match ALL rules (AND logic)."),
          rules: z.array(z.object({
            column: z.string().describe("Product field to check. Common: 'title', 'type', 'vendor', 'tag', 'variant_price', 'variant_compare_at_price', 'variant_weight', 'variant_inventory', 'variant_title'."),
            relation: z.string().describe("Comparison operator. Common: 'equals', 'not_equals', 'starts_with', 'ends_with', 'contains', 'not_contains', 'greater_than', 'less_than'."),
            condition: z.string().describe("Value to compare against. Use lowercase for text comparisons.")
          }))
        }).optional().describe("Optional. Smart collection rules for automatic product inclusion. Mutually exclusive with 'products' array."),
        metafields: z.array(z.object({
          key: z.string(),
          namespace: z.string(),
          value: z.string(),
          type: z.string()
        })).optional().describe("Optional. Collection metafields for custom data.")
      },
      async ({ title, descriptionHtml, handle, products, ruleSet, metafields }) => {
        try {
          const collection = await this.client.createCollection(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            {
              title,
              descriptionHtml,
              handle,
              products,
              ruleSet,
              metafields
            }
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(collection) }],
          };
        } catch (error) {
          return this.handleError("Failed to create collection", error);
        }
      }
    );

    this.mcpServer.tool(
      "update-collection",
      "Updates an existing collection's metadata, products, or rules. Can convert between manual and smart collections by providing products (manual) or ruleSet (smart). Only updates the fields provided; omitted fields remain unchanged.",
      {
        id: z.string().describe("Required. Collection ID to update (accepts numeric or GID format). Collection must exist."),
        title: z.string().optional().describe("Optional. Collection title."),
        descriptionHtml: z.string().optional().describe("Optional. HTML description."),
        handle: z.string().optional().describe("Optional. URL-friendly slug."),
        products: z.array(z.string()).optional().describe("Optional. Array of product IDs for manual collection. Replaces existing products."),
        ruleSet: z.object({
          appliedDisjunctively: z.boolean().describe("If true, OR logic. If false, AND logic."),
          rules: z.array(z.object({
            column: z.string().describe("Product field (e.g., 'title', 'type', 'vendor', 'tag')."),
            relation: z.string().describe("Operator (e.g., 'equals', 'contains', 'greater_than')."),
            condition: z.string().describe("Comparison value.")
          }))
        }).optional().describe("Optional. Smart collection rules. Converts to smart collection if provided."),
        metafields: z.array(z.object({
          key: z.string(),
          namespace: z.string(),
          value: z.string(),
          type: z.string()
        })).optional().describe("Optional. Collection metadata.")
      },
      async ({ id, title, descriptionHtml, handle, products, ruleSet, metafields }) => {
        try {
          const collection = await this.client.updateCollection(
            this.env.SHOPIFY_ACCESS_TOKEN,
            this.env.MYSHOPIFY_DOMAIN,
            {
              id,
              title,
              descriptionHtml,
              handle,
              products,
              ruleSet,
              metafields
            }
          );
          return {
            content: [{ type: "text", text: this.safeJsonStringify(collection) }],
          };
        } catch (error) {
          return this.handleError("Failed to update collection", error);
        }
      }
    );
  }
}
