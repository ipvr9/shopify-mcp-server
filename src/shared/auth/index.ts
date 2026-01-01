/**
 * Shared authentication utilities
 * Used by both Vercel and Cloudflare Workers platforms
 */

export {
  validateKindeToken,
  extractBearerToken,
  createUnauthorizedResponse,
  type JWTValidatorConfig,
  type TokenValidationResult,
} from "./jwt-validator.js";
