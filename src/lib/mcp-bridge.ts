import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import { isAuthConfigured } from "./supabase";

/**
 * Hosted (remote) MCP authentication (M10b). Remote ChatGPT/Claude web
 * connectors pass identity either as a Bearer Supabase Auth access token
 * (from OAuth) or via session cookies. Long-lived publisher tokens
 * (`pr_…`) and operator tokens continue to work for the stdio clients —
 * they never need to cross the remote path.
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
    // Bearer that isn't a valid JWT (e.g. an account-issued pr_ key) falls
    // through to the ingest routes, which know how to verify it.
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
