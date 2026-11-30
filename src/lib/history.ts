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
    .select("id, source, paper_id, title, format, provenance, opened_at")
    .eq("user_id", userId)
    .order("opened_at", { ascending: false })
    .limit(limit);
  if (error) return { error: "query" as const };
  return { data };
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
