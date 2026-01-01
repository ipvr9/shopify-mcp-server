/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable experimental features for MCP
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },

  // CORS headers for MCP endpoints
  async headers() {
    return [
      {
        // MCP endpoint
        source: "/api/mcp/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          {
            key: "Access-Control-Allow-Methods",
            value: "GET, POST, DELETE, OPTIONS",
          },
          {
            key: "Access-Control-Allow-Headers",
            value: "Content-Type, Authorization, Mcp-Session-Id",
          },
        ],
      },
      {
        // OAuth metadata endpoint
        source: "/.well-known/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS" },
          {
            key: "Access-Control-Allow-Headers",
            value: "Content-Type, Authorization",
          },
        ],
      },
    ];
  },

  // Ignore TypeScript errors during build (we'll handle them separately)
  typescript: {
    ignoreBuildErrors: false,
  },

  // Ignore ESLint errors during build
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
