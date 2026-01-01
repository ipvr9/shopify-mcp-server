/**
 * Root layout for Next.js App Router
 * Minimal layout since this is primarily an API server
 */

export const metadata = {
  title: "Shopify MCP Server",
  description: "Model Context Protocol server for Shopify Admin API",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
