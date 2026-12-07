import { createAppClient, createServiceClient } from "./supabase";

/**
 * Reading-history helpers (M6). Writes are best-effort and never throw into
 * the read path: an auth/history outage must never block reading.
 * Users only ever see their own rows (enforced by RLS + user scoping).
 */

export interface HistoryInput {
  source: string;
  paperId: string;
  title: string;
  format?: string | null;
  provenance?: string | null;
  handoffSlug?: string | null;
}

export interface HistoryRow {
  id: string;
  source: string;
  paper_id: string;
  title: string;
  format: string | null;
  provenance: string | null;
  handoff_slug: string | null;
  opened_at: string;
}

export interface HistoryEntry extends HistoryRow {
  /** The user's current durable library copy, when one exists. */
  librarySlug: string | null;
  /**
   * True for an agent-published paper whose library copy was deleted (and
   * which has no surviving handoff link). The history row is kept for the
   * user's records, but there is nothing left to open.
   */
  deleted: boolean;
}

export function resolveHistoryEntry(
  row: HistoryRow,
  librarySlug: string | null,
): HistoryEntry {
  return {
    ...row,
    librarySlug,
    deleted:
      row.provenance === "byom" && !librarySlug && !row.handoff_slug,
  };
}

/** Auto-record a read (upsert on (user, source, paper)). */
export async function recordHistory(
  userId: string,
  input: HistoryInput,
): Promise<void> {
  const supabase = createServiceClient();
  if (!supabase) return;
  try {
    await supabase.from("history").upsert(
      {
        user_id: userId,
        source: input.source,
        paper_id: input.paperId,
        title: input.title,
        format: input.format ?? null,
        provenance: input.provenance ?? null,
        handoff_slug: input.handoffSlug ?? null,
        opened_at: new Date().toISOString(),
      },
      { onConflict: "user_id,source,paper_id" },
    );
  } catch (err) {
    console.warn("History write failed (non-fatal):", err);
  }
}

export async function listHistory(userId: string, limit = 100) {
  const supabase = await createAppClient();
  if (!supabase) return { error: "unavailable" as const };
  const { data, error } = await supabase
    .from("history")
    .select("id, source, paper_id, title, format, provenance, handoff_slug, opened_at")
    .eq("user_id", userId)
    .order("opened_at", { ascending: false })
    .limit(limit);
  if (error) return { error: "query" as const };
  const rows = (data ?? []) as HistoryRow[];
  // Durable library links take precedence over ephemeral handoffs, so
  // history deep-links stay valid after the handoff TTL expires.
  const arxivIds = [
    ...new Set(
      rows
        .map((r) => (r.provenance === "byom" ? r.paper_id : null))
        .filter(Boolean) as string[],
    ),
  ];
  const libById = new Map<string, string>();
  if (arxivIds.length > 0) {
    const { data: libRows } = await supabase
      .from("byom_entries")
      .select("slug, arxiv_id")
      .eq("owner_id", userId)
      .in("arxiv_id", arxivIds);
    for (const row of (libRows ?? []) as { slug: string; arxiv_id: string }[]) {
      libById.set(row.arxiv_id, row.slug);
    }
  }
  return {
    data: rows.map((r) =>
      resolveHistoryEntry(r, libById.get(r.paper_id) ?? null),
    ),
  };
}

export async function deleteHistoryEntry(
  userId: string,
  entryId: string,
): Promise<boolean> {
  const supabase = await createAppClient();
  if (!supabase) return false;
  const { error } = await supabase
    .from("history")
    .delete()
    .eq("id", entryId)
    .eq("user_id", userId);
  return !error;
}

export async function clearHistory(userId: string): Promise<boolean> {
  const supabase = await createAppClient();
  if (!supabase) return false;
  const { error } = await supabase
    .from("history")
    .delete()
    .eq("user_id", userId);
  return !error;
}

/** Delete all durable data owned by the user (history + tokens). */
export async function deleteAccountData(userId: string): Promise<void> {
  const supabase = createServiceClient();
  if (!supabase) return;
  await supabase.from("history").delete().eq("user_id", userId);
  await supabase.from("api_tokens").delete().eq("user_id", userId);
  await supabase.auth.admin.deleteUser(userId);
}
