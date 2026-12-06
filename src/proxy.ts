import { NextResponse, type NextRequest } from "next/server";
import { parseSourceRoute } from "@/lib/sources";

function readRouteSegments(pathname: string): string[] | null {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "read" || parts.length < 3) return null;

  try {
    return parts.slice(1).map(decodeURIComponent);
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  // Refresh the Supabase session on account/API routes; anonymous reading
  // never requires it (env-gated inside the helper).
  if (request.nextUrl.pathname.startsWith("/account") || request.nextUrl.pathname.startsWith("/api/history") || request.nextUrl.pathname.startsWith("/api/account") || request.nextUrl.pathname.startsWith("/api/tokens") || request.nextUrl.pathname.startsWith("/auth/") || request.nextUrl.pathname.startsWith("/oauth/")) {
    try {
      const { updateSession } = await import("@/lib/supabase");
      return await updateSession(request);
    } catch {
      return NextResponse.next();
    }
  }

  const segments = readRouteSegments(request.nextUrl.pathname);
  const ref = segments
    ? parseSourceRoute(segments[0], segments.slice(1))
    : null;

  if (!ref) {
    return NextResponse.rewrite(new URL("/paper-not-found", request.url), {
      status: 404,
    });
  }

  const response = NextResponse.next();
  if (request.nextUrl.searchParams.has("h")) {
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: ["/read/:path*", "/account/:path*", "/auth/:path*", "/oauth/:path*", "/api/history", "/api/account", "/api/tokens"],
};
