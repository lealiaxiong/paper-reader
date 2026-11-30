import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import { createClient as createSbClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { cookies } from "next/headers";

/**
 * Identity helpers (M6). Everything is gated on the Supabase env vars being
 * present: without them the app is anonymous-only and byte-identical to the
 * pre-M6 behavior. Public reading never depends on auth; `getCurrentUser`
 * returns null for anonymous readers and never throws.
 */

export function isAuthConfigured(
  env: Partial<NodeJS.ProcessEnv> = process.env,
): boolean {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

function url(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_URL as string;
}

function anonKey(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;
}

/** Service-role client (server-only). Returns null when unconfigured. */
export function createServiceClient(): SupabaseClient | null {
  if (!isAuthConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createSbClient(url(), process.env.SUPABASE_SERVICE_ROLE_KEY as string, {
    auth: { persistSession: false },
  });
}

/** Cookie-scoped client for request handling (App Router). */
export async function createAppClient(): Promise<SupabaseClient | null> {
  if (!isAuthConfigured()) return null;
  const cookieStore = await cookies();
  return createServerClient(url(), anonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options);
        }
      },
    },
  });
}

export interface CurrentUser {
  id: string;
  email: string | undefined;
}

/** Current signed-in user, or null. Never throws. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  try {
    const supabase = await createAppClient();
    if (!supabase) return null;
    const { data } = await supabase.auth.getUser();
    if (!data.user) return null;
    return { id: data.user.id, email: data.user.email };
  } catch {
    return null;
  }
}

/** Like getCurrentUser, but the caller explicitly requires identity. */
export async function requireUser(): Promise<CurrentUser | null> {
  return getCurrentUser();
}

/**
 * Refresh the session from request cookies, returning a `next()`-style
 * response (the Supabase SSR middleware pattern). Never throws: a bad
 * Supabase config or an unreachable API degrades to unsigned state
 * instead of a 500.
 */
export async function updateSession(request: NextRequest) {
  const { NextResponse } = await import("next/server");
  try {
    const { createServerClient } = await import("@supabase/ssr");
    let supabaseResponse = NextResponse.next({ request });
    const supabase = createServerClient(url(), anonKey(), {
      cookies: {
        getAll() {
          return parseCookieHeader(request.headers.get("Cookie") ?? "").map(
            ({ name, value }) => ({ name, value: value ?? "" }),
          );
        },
        setAll(cookiesToSet) {
          supabaseResponse = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            supabaseResponse.cookies.set(name, value, options);
          }
        },
      },
    });
    await supabase.auth.getUser();
    return supabaseResponse;
  } catch {
    return NextResponse.next({ request });
  }
}
