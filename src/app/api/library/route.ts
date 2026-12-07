import { NextResponse, type NextRequest } from "next/server";
import { apiError } from "@/lib/http";
import { getCurrentUser, isAuthConfigured } from "@/lib/supabase";
import { authenticatePublisherWithAccounts } from "@/lib/publish-auth";
import {
  findByomEntryByArxivId,
  libraryPaperSummary,
  listByomEntries,
} from "@/lib/byom-library";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

/** List the signed-in user's durable BYOM entries, or look one up by arXiv ID. */
export async function GET(req: NextRequest) {
  if (!isAuthConfigured()) {
    return apiError(401, "UNAUTHORIZED", "Sign in to view your library.", undefined, NO_STORE);
  }
  let userId: string | null = (await getCurrentUser())?.id ?? null;
  if (!userId) {
    // Local MCP callers use an account-issued agent key instead of cookies.
    const publisherAuth = await authenticatePublisherWithAccounts(req);
    if (publisherAuth?.publisherId.startsWith("user:")) {
      userId = publisherAuth.publisherId.slice("user:".length);
    }
  }
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to view your library.", undefined, NO_STORE);
  }

  const arxivId = req.nextUrl.searchParams.get("arxivId");
  if (arxivId) {
    if (!/^\d{4}\.\d{4,5}$/.test(arxivId)) {
      return apiError(400, "INVALID_SCHEMA", "arxivId must look like 2401.01234.", undefined, NO_STORE);
    }
    const entry = await findByomEntryByArxivId(userId, arxivId);
    return NextResponse.json(
      entry ? { found: true, ...libraryPaperSummary(entry) } : { found: false, arxivId },
      { headers: NO_STORE },
    );
  }

  const entries = await listByomEntries(userId);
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
