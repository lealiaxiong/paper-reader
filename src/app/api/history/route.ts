import { NextResponse, type NextRequest } from "next/server";
import { apiError } from "@/lib/http";
import { getCurrentUser } from "@/lib/supabase";
import {
  clearHistory,
  deleteHistoryEntry,
  listHistory,
} from "@/lib/history";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Signed-in history: list (or export) and delete entries. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to view your history.", undefined, NO_STORE);
  }
  const format = req.nextUrl.searchParams.get("format");
  const result = await listHistory(user.id, 500);
  if ("error" in result) {
    return apiError(503, "STORAGE_UNAVAILABLE", "History could not be read.", undefined, NO_STORE);
  }
  const entries = result.data ?? [];
  if (format === "csv") {
    const csv = [
      "source,paperId,title,format,provenance,openedAt",
      ...entries.map((e) =>
        [
          e.source,
          e.paper_id,
          `"${String(e.title ?? "").replace(/"/g, '""')}"`,
          e.format ?? "",
          e.provenance ?? "",
          e.opened_at,
        ].join(","),
      ),
    ].join("\n");
    return new NextResponse(csv, {
      headers: {
        ...NO_STORE,
        "Content-Type": "text/csv",
        "Content-Disposition": "attachment; filename=paper-reader-history.csv",
      },
    });
  }
  return NextResponse.json({ entries }, { headers: NO_STORE });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to modify your history.", undefined, NO_STORE);
  }
  let body: { id?: unknown; clearAll?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return apiError(400, "INVALID_JSON", "The request body is not valid JSON.");
  }
  if (body.clearAll === true) {
    const ok = await clearHistory(user.id);
    return ok
      ? NextResponse.json({ cleared: true }, { headers: NO_STORE })
      : apiError(503, "STORAGE_UNAVAILABLE", "History could not be cleared.", undefined, NO_STORE);
  }
  if (typeof body.id !== "string" || body.id.length === 0) {
    return apiError(400, "INVALID_SCHEMA", "Provide an entry id or clearAll.");
  }
  const ok = await deleteHistoryEntry(user.id, body.id);
  return ok
    ? NextResponse.json({ deleted: true }, { headers: NO_STORE })
    : apiError(503, "STORAGE_UNAVAILABLE", "History entry could not be deleted.", undefined, NO_STORE);
}
