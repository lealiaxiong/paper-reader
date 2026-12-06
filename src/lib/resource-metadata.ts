/**
 * RFC 9728 Protected Resource Metadata (M10c) for the hosted MCP endpoint.
 *
 * Claude web (and other MCP clients) discover the OAuth server by first
 * reading `/.well-known/oauth-protected-resource`, then the authorization
 * server's discovery document. The `resource` here must be the exact MCP
 * endpoint URL; `authorization_servers` must be the exact Supabase issuer
 * (`https://<ref>.supabase.co/auth/v1`).
 */

export interface ProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  scopes_supported: string[];
}

export const MCP_PATH = "/api/mcp";
export const PRM_PATH = "/.well-known/oauth-protected-resource";

/** Absolute URL of the MCP endpoint for the current deployment. */
export function mcpResourceUrl(origin: string): string {
  return `${origin.replace(/\/+$/, "")}${MCP_PATH}`;
}

/** Absolute URL of the protected-resource metadata document. */
export function protectedResourceMetadataUrl(origin: string): string {
  return `${origin.replace(/\/+$/, "")}${PRM_PATH}`;
}

export function buildProtectedResourceMetadata(
  origin: string,
  env: Partial<NodeJS.ProcessEnv> = process.env,
): ProtectedResourceMetadata {
  const raw = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  // NEXT_PUBLIC_SUPABASE_URL is the project origin (`https://<ref>.supabase.co`);
  // the OAuth issuer is that origin plus `/auth/v1`. If the env already
  // includes the suffix (local/dev setups), keep it as-is.
  const issuer = raw && !raw.endsWith("/auth/v1") ? `${raw}/auth/v1` : raw;
  return {
    resource: mcpResourceUrl(origin),
    authorization_servers: issuer ? [issuer] : [],
    scopes_supported: ["openid", "email", "profile"],
  };
}

/**
 * `WWW-Authenticate` challenge for a 401 from `/api/mcp`. When the caller
 * sent a Bearer token that did not authenticate, include
 * `error="invalid_token"` (RFC 6750) so the client knows to re-authenticate
 * rather than retry the same credential.
 */
export function wwwAuthenticateChallenge(origin: string, hasBearer: boolean): string {
  const metadata = protectedResourceMetadataUrl(origin);
  if (hasBearer) {
    return `Bearer error="invalid_token", resource_metadata="${metadata}"`;
  }
  return `Bearer resource_metadata="${metadata}"`;
}
