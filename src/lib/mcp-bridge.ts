import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import { isAuthConfigured } from "./supabase";

/**
 * Hosted (remote) MCP authentication (M10b/M10c). Remote connectors pass
 * identity as a Bearer Supabase Auth access token (from OAuth), session cookies,
 * or — as a spike aid and fallback — an account-issued `pr_…` agent key.
 * Operator `PUBLISH_TOKENS` are never accepted here: they identify a deploy
 * operator, not a user, and must not gain a user-scoped publisher identity.
 */

export function cookieAuthCookies(cookieHeader: string): { name: string; value: string }[] {
  return parseCookieHeader(cookieHeader ?? "").map(({ name, value }) => ({
    name,
    value: value ?? "",
  }));
}

export async function authenticateMcpRequest(
  request: Request,
): Promise<{ userId: string; publisherId: string } | null> {
  if (!isAuthConfigured()) return null;
  const { createClient } = await import("@supabase/supabase-js");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;

  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (bearer) {
    const { data } = await client.auth.getUser(bearer);
    if (data.user) {
      return { userId: data.user.id, publisherId: `user:${data.user.id}` };
    }
    // Account-issued agent keys (M10c fallback / spike aid): a Bearer that
    // is not a Supabase JWT may be a `pr_…` key. Verify it the same way the
    // ingest routes do. Anything else (notably operator PUBLISH_TOKENS)
    // falls through to the cookie check and is rejected.
    if (bearer.startsWith("pr_")) {
      try {
        const { verifyApiToken } = await import("./api-tokens");
        const verified = await verifyApiToken(bearer);
        if (verified) {
          return { userId: verified.userId, publisherId: `user:${verified.userId}` };
        }
      } catch {
        return null;
      }
    }
  }

  const cookies = cookieAuthCookies(request.headers.get("cookie") ?? "");
  const hasAuthCookie = cookies.some((c) => c.name.startsWith("sb-"));
  if (hasAuthCookie) {
    let userId: string | null = null;
    try {
      const ssr = createServerClient(supabaseUrl, anonKey, {
        cookies: {
          getAll() {
            return cookies;
          },
          setAll() {},
        },
      });
      const { data } = await ssr.auth.getUser();
      userId = data.user?.id ?? null;
    } catch {
      userId = null;
    }
    if (userId) {
      return { userId, publisherId: `user:${userId}` };
    }
  }

  return null;
}
