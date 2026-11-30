import { NextResponse, type NextRequest } from "next/server";
import { apiError } from "@/lib/http";
import { getCurrentUser } from "@/lib/supabase";
import {
  deleteByomEntry,
  forkByomEntry,
  getByomEntry,
} from "@/lib/byom-library";
import { recordHistory } from "@/lib/history";
import { SLUG_PATTERN } from "@/lib/handoff";

type RouteContext = {
  params: Promise<{ slug: string }>;
};

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Capability read: anyone with the durable slug can open the snapshot. */
export async function GET(_req: NextRequest, { params }: RouteContext) {
  const { slug } = await params;
  if (!SLUG_PATTERN.test(slug)) {
    return apiError(404, "LIBRARY_NOT_FOUND", "That reading link does not exist.", undefined, NO_STORE);
  }
  const entry = await getByomEntry(slug);
  if (!entry) {
    return apiError(410, "LIBRARY_EXPIRED", "That reading link was deleted by its owner.", undefined, NO_STORE);
  }
  // Deterministic HTML wins when it exists (409-style surfacing is left to
  // the reader, which checks the canonical deterministic route first).
  const user = await getCurrentUser();
  if (user) {
    await recordHistory(user.id, {
      source: "arxiv",
      paperId: entry.arxivId,
      title: entry.payload.title,
      format: "pdf",
      provenance: "byom",
    });
  }
  return NextResponse.json(
    {
      data: entry.payload,
      provenance: "byom",
      arxivId: entry.arxivId,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      client: entry.client ?? null,
      durable: true,
      owned: Boolean(user && user.id === entry.ownerId),
    },
    { headers: NO_STORE },
  );
}

/** Owner-only delete: purge the entry (shared links stop immediately). */
export async function DELETE(_req: NextRequest, { params }: RouteContext) {
  const { slug } = await params;
  if (!SLUG_PATTERN.test(slug)) {
    return apiError(404, "LIBRARY_NOT_FOUND", "That reading link does not exist.", undefined, NO_STORE);
  }
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to delete from your library.", undefined, NO_STORE);
  }
  const entry = await getByomEntry(slug);
  if (!entry) {
    return apiError(404, "LIBRARY_NOT_FOUND", "That reading link does not exist.", undefined, NO_STORE);
  }
  if (entry.ownerId !== user.id) {
    return apiError(403, "FORBIDDEN", "This entry belongs to another account.", undefined, NO_STORE);
  }
  const deleted = await deleteByomEntry(slug);
  if (!deleted) {
    return apiError(503, "STORAGE_UNAVAILABLE", "The entry could not be deleted.", undefined, NO_STORE);
  }
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}

/** Recipient fork: copy this shared snapshot into the caller's library. */
export async function POST(_req: NextRequest, { params }: RouteContext) {
  const { slug } = await params;
  if (!SLUG_PATTERN.test(slug)) {
    return apiError(404, "LIBRARY_NOT_FOUND", "That reading link does not exist.", undefined, NO_STORE);
  }
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to add this paper to your library.", undefined, NO_STORE);
  }
  const entry = await getByomEntry(slug);
  if (!entry) {
    return apiError(410, "LIBRARY_EXPIRED", "That reading link was deleted by its owner.", undefined, NO_STORE);
  }
  const forked = await forkByomEntry(entry, user.id);
  if (!forked) {
    return apiError(503, "STORAGE_UNAVAILABLE", "The paper could not be added.", undefined, NO_STORE);
  }
  return NextResponse.json(
    {
      slug: forked.slug,
      url: `/read/arxiv/${forked.arxivId}?d=${forked.slug}`,
    },
    { status: 200, headers: NO_STORE },
  );
}
