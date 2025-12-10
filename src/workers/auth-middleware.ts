/**
 * JWT Validation Middleware
 *
 * Validates JWT tokens from the configured OAuth provider (Kinde by default).
 * This module is provider-agnostic - to use a different provider:
 * 1. Update the JWKS URL to point to your provider's public keys
 * 2. Update the issuer and audience claims to match your provider
 */

import { jwtVerify, createRemoteJWKSet, type JWTPayload } from "jose";
import { Env, UserClaims } from './types.js';

export interface ValidationResult {
  valid: boolean;
  payload?: UserClaims;
  error?: string;
}

/**
 * Validate JWT token from Authorization header
 *
 * To swap auth providers:
 * 1. Update the JWKS URL construction to point to your provider
 * 2. Update issuer/audience validation claims
 * 3. Ensure your provider supports RS256 signatures
 */
export async function validateJWT(
  request: Request,
  env: Env
): Promise<ValidationResult> {
  // Extract Bearer token
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return { valid: false, error: "Missing or invalid Authorization header" };
  }

  const token = authHeader.substring(7);

  try {
    // Get auth provider's public keys (Kinde in this case)
    // REPLACE THIS URL for different OAuth providers
    const JWKS = createRemoteJWKSet(
      new URL(`${env.KINDE_DOMAIN}/.well-known/jwks`)
    );

    // Verify JWT signature and claims
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: env.KINDE_DOMAIN,
      audience: env.KINDE_AUDIENCE,
    });

    return { valid: true, payload: payload as UserClaims };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("JWT verification failed:", errorMessage);
    return {
      valid: false,
      error: `JWT verification failed: ${errorMessage}`
    };
  }
}

/**
 * Middleware factory for requiring authentication
 * Returns an error Response if auth fails, null if auth succeeds
 */
export function requireAuth(env: Env) {
  return async (request: Request): Promise<Response | null> => {
    const { valid, error } = await validateJWT(request, env);

    if (!valid) {
      return new Response(
        JSON.stringify({ error: error || "Unauthorized" }),
        {
          status: 401,
          headers: {
            "Content-Type": "application/json",
            "WWW-Authenticate": `Bearer realm="${env.KINDE_AUDIENCE}", error="invalid_token"`,
          },
        }
      );
    }

    // Attach user info to request for tool handlers
    // Note: In Workers, we can't directly mutate the Request object,
    // so handlers should re-validate or we need to pass user info separately
    return null; // Continue to handler
  };
}

/**
 * Extract user info from validated token
 * Call this after validateJWT succeeds
 */
export function extractUserInfo(payload: JWTPayload): {
  email: string;
  userId: string;
  name?: string;
} {
  return {
    email: payload.email as string || "",
    userId: payload.sub as string || "",
    name: payload.given_name || payload.family_name
      ? `${payload.given_name || ""} ${payload.family_name || ""}`.trim()
      : undefined,
  };
}
