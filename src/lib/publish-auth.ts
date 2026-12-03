import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export type PublisherAuth = {
  /** Raw bearer token; never log or persist it. */
  token: string;
  /** Stable, non-reversible publisher identity. */
  publisherId: string;
};

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;

/** Deploy-issued tokens. Comma-separated so one deploy can serve several publishers. */
function configuredTokens(): string[] {
  return (process.env.PUBLISH_TOKENS ?? "")
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function publisherIdFor(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Fail closed when no publisher tokens are configured. */
export function isPublishConfigured(): boolean {
  if (configuredTokens().length > 0) return true;
  // Account-issued tokens (M6) also configure publishing once Supabase is up.
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

export function bearerToken(req: NextRequest): string | null {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(BEARER_PATTERN);
  return match ? match[1].trim() : null;
}

/** Resolve a configured publisher from the request bearer token. */
export function authenticatePublisher(req: NextRequest): PublisherAuth | null {
  const token = bearerToken(req);
  if (!token) return null;
  for (const candidate of configuredTokens()) {
    if (safeEqual(token, candidate)) {
      return { token, publisherId: publisherIdFor(token) };
    }
  }
  return null;
}

/**
 * Verify a Supabase Auth access token (session/JWT) to a user identity.
 * Used by the hosted MCP connector (M10b): remote callers authenticate with
 * their OAuth/session JWT, never with a long-lived publisher token.
 */
export async function authenticateSupabaseJwt(
  token: string,
): Promise<PublisherAuth | null> {
  if (!isAuthConfiguredSafe()) return null;
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL as string,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data } = await client.auth.getUser(token);
    if (!data.user) return null;
    return { token, publisherId: `user:${data.user.id}` };
  } catch {
    return null;
  }
}

function isAuthConfiguredSafe(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

/**
 * Like authenticatePublisher, but also honors account-issued API tokens.
 * Returns the same shape so rate-limit/ownership logic is shared; the
 * publisherId is the user's identity. Falls back to the synchronous
 * operator-token check first (the common path) and only hits the database
 * when that misses AND auth is configured.
 */
export async function authenticatePublisherWithAccounts(
  req: NextRequest,
): Promise<PublisherAuth | null> {
  const direct = authenticatePublisher(req);
  if (direct) return direct;
  const token = bearerToken(req);
  if (token?.startsWith("pr_")) {
    try {
      const { verifyApiToken } = await import("./api-tokens");
      const verified = await verifyApiToken(token);
      if (verified) {
        return { token, publisherId: `user:${verified.userId}` };
      }
    } catch {
      return null;
    }
  }
  // Supabase session/JWT (hosted MCP + web connectors, M10b).
  if (token) {
    const jwtAuth = await authenticateSupabaseJwt(token);
    if (jwtAuth) return jwtAuth;
  }
  const { getCurrentUser } = await import("./supabase");
  const user = await getCurrentUser();
  if (user) {
    return { token: token ?? "", publisherId: `user:${user.id}` };
  }
  return null;
}

/** Admin token for takedowns. Never a publisher identity. */
export function isAdminRequest(req: NextRequest): boolean {
  const admin = process.env.ADMIN_TOKEN?.trim();
  if (!admin) return false;
  const token = bearerToken(req);
  return token !== null && safeEqual(token, admin);
}
