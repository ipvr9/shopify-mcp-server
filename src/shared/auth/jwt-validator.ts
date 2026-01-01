/**
 * Shared JWT Validation for Kinde Auth
 *
 * Works on both Vercel and Cloudflare Workers platforms.
 * Uses the jose library for JWT verification.
 *
 * To swap auth providers:
 * 1. Update the JWKS URL construction in validateKindeToken()
 * 2. Update issuer/audience validation claims
 * 3. Adjust claim extraction in TokenValidationResult
 */

import { jwtVerify, createRemoteJWKSet, type JWTPayload } from "jose";

export interface JWTValidatorConfig {
  /** Kinde domain (e.g., "https://your-business.kinde.com") */
  kindeDomain: string;
  /** Kinde API audience identifier */
  kindeAudience: string;
  /** Optional list of allowed user emails */
  allowedUsers?: string[];
}

export interface TokenValidationResult {
  valid: boolean;
  payload?: JWTPayload;
  email?: string;
  userId?: string;
  name?: string;
  error?: string;
}

/**
 * Validate a Kinde JWT token
 *
 * @param token - Bearer token (without "Bearer " prefix)
 * @param config - Validation configuration
 * @returns Validation result with user info if valid
 */
export async function validateKindeToken(
  token: string,
  config: JWTValidatorConfig
): Promise<TokenValidationResult> {
  try {
    // Get Kinde's public keys for JWT verification
    const JWKS = createRemoteJWKSet(
      new URL(`${config.kindeDomain}/.well-known/jwks`)
    );

    // Verify JWT signature and claims
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: config.kindeDomain,
      audience: config.kindeAudience,
    });

    // Extract user info from JWT claims
    const email = (payload.email as string) || "";
    const userId = payload.sub || "";
    const name =
      payload.given_name || payload.family_name
        ? `${payload.given_name || ""} ${payload.family_name || ""}`.trim()
        : undefined;

    // Check user whitelist if configured
    if (config.allowedUsers && config.allowedUsers.length > 0) {
      const normalizedEmail = email.toLowerCase();
      const normalizedAllowed = config.allowedUsers.map((u) => u.toLowerCase());

      if (!normalizedAllowed.includes(normalizedEmail)) {
        return {
          valid: false,
          error: `User ${email} is not in the allowed users list`,
        };
      }
    }

    return {
      valid: true,
      payload,
      email,
      userId,
      name,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("JWT verification failed:", errorMessage);
    return {
      valid: false,
      error: `JWT verification failed: ${errorMessage}`,
    };
  }
}

/**
 * Extract bearer token from Authorization header
 *
 * @param authHeader - Full Authorization header value
 * @returns Token string or null if invalid
 */
export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader?.startsWith("Bearer ")) {
    return null;
  }
  return authHeader.substring(7);
}

/**
 * Create an unauthorized response with proper headers
 *
 * @param error - Error message to include
 * @param audience - OAuth audience for WWW-Authenticate header
 * @returns Response object with 401 status
 */
export function createUnauthorizedResponse(
  error: string,
  audience: string
): Response {
  return new Response(JSON.stringify({ error }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer realm="${audience}", error="invalid_token"`,
    },
  });
}
