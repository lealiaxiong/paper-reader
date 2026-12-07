import { createHash, randomBytes } from "node:crypto";
import { createServiceClient } from "./supabase";
import { sourcePath } from "./sources";
import type { ReaderPayload } from "./types";

/**
 * Durable BYOM entries (M7a). Owner-scoped library copies of PDF-only
 * papers that outlive the ephemeral handoff. The unguessable slug is the
 * capability (like handoffs, but without a TTL); owner delete purges the
 * entry, which makes every shared link for it stop immediately.
 */

export interface ByomEntry {
  id: string;
  slug: string;
  ownerId: string;
  arxivId: string;
  payload: ReaderPayload;
  client?: { name?: string; model?: string; skillVersion?: string };
  contentHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface ByomClient {
  name?: string;
  model?: string;
  skillVersion?: string;
}

export interface LibraryPaperSummary {
  slug: string;
  url: string;
  arxivId: string;
  title: string;
  updatedAt: string;
  hasNotes: boolean;
  explainedFigureIds: string[];
}

/** Owner-facing summary used by library lookup APIs and MCP tools. */
export function libraryPaperSummary(entry: ByomEntry): LibraryPaperSummary {
  const explainedFigureIds = entry.payload.figures
    .filter((figure) => figure.explanation)
    .map((figure) => figure.id);
  return {
    slug: entry.slug,
    url: `${sourcePath({ source: "arxiv", id: entry.arxivId })}?d=${entry.slug}`,
    arxivId: entry.arxivId,
    title: entry.payload.title,
    updatedAt: entry.updatedAt,
    hasNotes: explainedFigureIds.length > 0,
    explainedFigureIds,
  };
}

/** Unlisted, unguessable address for a durable entry. */
export function newLibrarySlug(): string {
  return randomBytes(18).toString("base64url");
}

export function libraryContentHash(payload: ReaderPayload): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

interface Row {
  id: string;
  slug: string;
  owner_id: string;
  arxiv_id: string;
  payload: ReaderPayload;
  client?: ByomClient | null;
  content_hash: string;
  created_at: string;
  updated_at: string;
}

function toEntry(row: Row): ByomEntry {
  return {
    id: row.id,
    slug: row.slug,
    ownerId: row.owner_id,
    arxivId: row.arxiv_id,
    payload: row.payload,
    ...(row.client ? { client: row.client } : {}),
    contentHash: row.content_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Create-or-update the owner's entry for this paper (one current copy per
 * owner per paper). Republishing keeps the same slug so old links keep
 * working, refreshing the payload in place.
 */
export async function upsertByomEntry(input: {
  ownerId: string;
  arxivId: string;
  payload: ReaderPayload;
  client?: ByomClient;
}): Promise<ByomEntry | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const hash = libraryContentHash(input.payload);
  const now = new Date().toISOString();

  const existing = await supabase
    .from("byom_entries")
    .select("*")
    .eq("owner_id", input.ownerId)
    .eq("arxiv_id", input.arxivId)
    .maybeSingle();
  if (existing.error) return null;

  if (existing.data) {
    const { data, error } = await supabase
      .from("byom_entries")
      .update({
        payload: input.payload,
        client: input.client ?? null,
        content_hash: hash,
        updated_at: now,
      })
      .eq("id", existing.data.id)
      .select("*")
      .single();
    return error || !data ? null : toEntry(data as Row);
  }

  const { data, error } = await supabase
    .from("byom_entries")
    .insert({
      slug: newLibrarySlug(),
      owner_id: input.ownerId,
      arxiv_id: input.arxivId,
      payload: input.payload,
      client: input.client ?? null,
      content_hash: hash,
    })
    .select("*")
    .single();
  return error || !data ? null : toEntry(data as Row);
}

export async function getByomEntry(
  slug: string,
): Promise<ByomEntry | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("byom_entries")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  if (error || !data) return null;
  return toEntry(data as Row);
}

/**
 * Owner-scoped lookup used to reuse an existing durable `?d=` link instead of
 * republishing the same paper. Returns null for another account's paper.
 */
export async function findByomEntryByArxivId(
  ownerId: string,
  arxivId: string,
): Promise<ByomEntry | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("byom_entries")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("arxiv_id", arxivId)
    .maybeSingle();
  if (error || !data) return null;
  return toEntry(data as Row);
}

/** Pure payload merge used by updateByomEntryExplanations and tests. */
export function applyByomEntryExplanations(
  entry: ByomEntry,
  explanations: Record<string, string>,
  client?: ByomClient,
): ByomEntry {
  const payload: ReaderPayload = {
    ...entry.payload,
    figures: entry.payload.figures.map((figure) => {
      const explanation = explanations[figure.id];
      return explanation ? { ...figure, explanation } : figure;
    }),
  };
  if (payload.figures.some((figure) => figure.explanation)) {
    payload.explanationSource = "byom";
    if (client) payload.explanationClient = client;
  }
  return { ...entry, payload };
}

/**
 * Update figure notes in a durable library entry without changing its slug.
 * Only figures already in the payload are touched — unknown ids are ignored,
 * matching the handoff update behavior. Returns the updated entry, or null
 * when the entry does not exist or storage is unavailable.
 */
export async function updateByomEntryExplanations(
  slug: string,
  explanations: Record<string, string>,
  client?: ByomClient,
): Promise<ByomEntry | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const existing = await getByomEntry(slug);
  if (!existing) return null;

  const updated = applyByomEntryExplanations(existing, explanations, client);
  const hasKnownFigure = updated.payload.figures.some(
    (figure) => explanations[figure.id],
  );
  if (!hasKnownFigure) return existing;

  const { data, error } = await supabase
    .from("byom_entries")
    .update({
      payload: updated.payload,
      content_hash: libraryContentHash(updated.payload),
      updated_at: new Date().toISOString(),
    })
    .eq("slug", slug)
    .select("*")
    .single();
  return error || !data ? null : toEntry(data as Row);
}

export async function listByomEntries(ownerId: string): Promise<ByomEntry[]> {
  const supabase = createServiceClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("byom_entries")
    .select("*")
    .eq("owner_id", ownerId)
    .order("updated_at", { ascending: false });
  if (error || !data) return [];
  return (data as Row[]).map(toEntry);
}

export async function deleteByomEntry(
  slug: string,
): Promise<ByomEntry | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const existing = await getByomEntry(slug);
  if (!existing) return null;
  const { error } = await supabase
    .from("byom_entries")
    .delete()
    .eq("slug", slug);
  return error ? null : existing;
}

/**
 * Fork an entry into the recipient's own library copy (re-validated at
 * read time by the shared sanitizer on publish; the stored payload was
 * already sanitized at first ingest). Forks are independent copies:
 * later deletion of the original never affects them.
 */
export async function forkByomEntry(
  source: ByomEntry,
  recipientId: string,
): Promise<ByomEntry | null> {
  if (source.ownerId === recipientId) {
    // Already yours — return the existing entry.
    const supabase = createServiceClient();
    if (!supabase) return null;
    const { data } = await supabase
      .from("byom_entries")
      .select("*")
      .eq("owner_id", recipientId)
      .eq("arxiv_id", source.arxivId)
      .maybeSingle();
    return data ? toEntry(data as Row) : null;
  }
  return upsertByomEntry({
    ownerId: recipientId,
    arxivId: source.arxivId,
    payload: source.payload,
    client: source.client,
  });
}
