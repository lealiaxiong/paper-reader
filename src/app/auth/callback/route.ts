import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/** Email magic-link callback: exchange the code, then route home (or back to consent). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const origin = url.origin;
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL as string,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
    {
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
    },
  );
  if (code) {
    await supabase.auth.exchangeCodeForSession(code);
  }
  const { resolveCallbackNext } = await import("@/lib/oauth-redirect");
  const next = resolveCallbackNext(url.searchParams.get("next"));
  return NextResponse.redirect(`${origin}${next}`);
}
