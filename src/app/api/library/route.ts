import { NextResponse } from "next/server";
import { apiError } from "@/lib/http";
import { getCurrentUser, isAuthConfigured } from "@/lib/supabase";
import { listByomEntries } from "@/lib/byom-library";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

/** List the signed-in user's durable BYOM entries. */
export async function GET() {
  if (!isAuthConfigured()) {
    return apiError(401, "UNAUTHORIZED", "Sign in to view your library.", undefined, NO_STORE);
  }
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to view your library.", undefined, NO_STORE);
  }
  const entries = await listByomEntries(user.id);
  return NextResponse.json(
    {
      entries: entries.map((e) => ({
        slug: e.slug,
        arxivId: e.arxivId,
        title: e.payload.title,
        client: e.client ?? null,
        updatedAt: e.updatedAt,
      })),
    },
    { headers: NO_STORE },
  );
}
