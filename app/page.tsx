/**
 * Root page - displays server info and health status
 */

export default function Home() {
  return (
    <main style={{ padding: "2rem", fontFamily: "system-ui, sans-serif" }}>
      <h1>Shopify MCP Server</h1>
      <p>Model Context Protocol server for Shopify Admin API</p>

      <h2>Endpoints</h2>
      <ul>
        <li>
          <code>/api/mcp</code> - MCP endpoint (Streamable HTTP)
        </li>
        <li>
          <code>/.well-known/oauth-protected-resource</code> - OAuth metadata
        </li>
      </ul>

      <h2>Authentication</h2>
      <p>
        This server uses OAuth 2.1 with Kinde Auth. MCP clients should obtain a
        token from Kinde and include it in the Authorization header.
      </p>

      <h2>Documentation</h2>
      <p>
        <a
          href="https://github.com/your-repo/shopify-mcp-server"
          target="_blank"
          rel="noopener noreferrer"
        >
          View on GitHub
        </a>
      </p>
    </main>
  );
}
