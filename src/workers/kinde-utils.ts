/**
 * Kinde OAuth Utility Functions
 *
 * Helper functions for constructing OAuth authorization URLs
 * and exchanging authorization codes for access tokens.
 *
 * These utilities are adapted for Kinde's OAuth 2.1 implementation.
 */

/**
 * Constructs an authorization URL for Kinde.
 *
 * @param options - Configuration for the authorization URL
 * @returns The complete authorization URL with query parameters
 */
export function getUpstreamAuthorizeUrl({
  upstream_url,
  client_id,
  scope,
  redirect_uri,
  state,
}: {
  upstream_url: string;
  client_id: string;
  scope: string;
  redirect_uri: string;
  state?: string;
}): string {
  const upstream = new URL(upstream_url);
  upstream.searchParams.set("client_id", client_id);
  upstream.searchParams.set("redirect_uri", redirect_uri);
  upstream.searchParams.set("scope", scope);
  upstream.searchParams.set("response_type", "code");

  if (state) {
    upstream.searchParams.set("state", state);
  }

  return upstream.href;
}

/**
 * Fetches an access token from Kinde by exchanging an authorization code.
 *
 * This implements the OAuth 2.1 token exchange flow with Kinde's token endpoint.
 *
 * @param options - Token exchange parameters
 * @returns A promise resolving to [accessToken, null] on success or [null, errorResponse] on failure
 */
export async function fetchUpstreamAuthToken({
  client_id,
  client_secret,
  code,
  redirect_uri,
  upstream_url,
}: {
  code: string | undefined;
  upstream_url: string;
  client_secret: string;
  redirect_uri: string;
  client_id: string;
}): Promise<[string, null] | [null, Response]> {
  if (!code) {
    console.error("Token exchange failed: missing authorization code");
    return [null, new Response("Missing authorization code", { status: 400 })];
  }

  // Kinde token endpoint expects standard OAuth 2.1 token exchange
  const tokenBody = new URLSearchParams({
    client_id,
    client_secret,
    code,
    redirect_uri,
    grant_type: "authorization_code",
  });

  try {
    const resp = await fetch(upstream_url, {
      body: tokenBody.toString(),
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      method: "POST",
    });

    if (!resp.ok) {
      const errorText = await resp.text();
      console.error(`Token exchange failed with status ${resp.status}:`, errorText);
      return [
        null,
        new Response(
          `Failed to fetch access token from Kinde: ${resp.status} ${resp.statusText}`,
          { status: 500 }
        ),
      ];
    }

    // Kinde returns JSON response
    const body = await resp.json() as {
      access_token?: string;
      token_type?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (body.error) {
      console.error("Token exchange error:", body.error, body.error_description);
      return [
        null,
        new Response(
          `Kinde authentication error: ${body.error_description || body.error}`,
          { status: 400 }
        ),
      ];
    }

    const accessToken = body.access_token;
    if (!accessToken) {
      console.error("Token exchange succeeded but access_token missing from response");
      return [
        null,
        new Response("Missing access token in Kinde response", { status: 500 })
      ];
    }

    return [accessToken, null];
  } catch (error) {
    console.error("Token exchange request failed:", error);
    return [
      null,
      new Response(
        `Failed to communicate with Kinde: ${error instanceof Error ? error.message : String(error)}`,
        { status: 500 }
      ),
    ];
  }
}
