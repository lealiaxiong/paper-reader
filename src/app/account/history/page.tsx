"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Entry = {
  id: string;
  source: string;
  paper_id: string;
  title: string;
  format: string | null;
  provenance: string | null;
  handoff_slug: string | null;
  librarySlug: string | null;
  deleted: boolean;
  opened_at: string;
};

function paperHref(e: Entry): string {
  const base = `/read/${e.source}/${e.paper_id}`;
  if (e.librarySlug) return `${base}?d=${e.librarySlug}`;
  if (e.handoff_slug) return `${base}?h=${e.handoff_slug}`;
  return base;
}

function provenanceLabel(provenance: string | null): string | null {
  if (!provenance) return null;
  return provenance === "byom" ? "Agent Assist" : provenance;
}

export default function HistoryPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);

  async function load() {
    const res = await fetch("/api/history", { headers: { Accept: "application/json" } });
    if (res.ok) {
      const body = (await res.json()) as { entries?: Entry[] };
      setEntries(body.entries ?? []);
    }
    setLoaded(true);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, []);

  async function removeEntry(id: string) {
    await fetch("/api/history", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    load();
  }

  async function clearAll() {
    if (!window.confirm("Clear all reading history?")) return;
    await fetch("/api/history", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clearAll: true }),
    });
    load();
  }

  return (
    <main className="mx-auto w-full max-w-[760px] px-4 pb-16 pt-10 sm:px-6">
      <Link href="/account" className="text-xs text-subtle hover:text-foreground">← Account</Link>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-reading text-3xl font-semibold">Reading history</h1>
        <div className="flex gap-2">
          <a href="/api/history?format=csv" className="rounded-lg border border-border px-3 py-2 text-sm">
            Export CSV
          </a>
          <button type="button" onClick={clearAll} className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700">
            Clear all
          </button>
        </div>
      </div>

      {!loaded ? (
        <p className="mt-8 text-sm text-muted">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="mt-8 text-sm text-muted">No history yet. Papers you read while signed in appear here.</p>
      ) : (
        <ul className="mt-6 divide-y divide-border rounded-xl border border-border bg-surface">
          {entries.map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                {e.deleted ? (
                  <span
                    className="flex min-w-0 items-center gap-2 font-reading text-[15px] font-medium text-subtle"
                    title="This paper was deleted from your library. Its history entry is kept for your records."
                  >
                    <span className="truncate">{e.title || e.paper_id}</span>
                    <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide">
                      Deleted
                    </span>
                  </span>
                ) : (
                  <Link
                    href={paperHref(e)}
                    className="block truncate font-reading text-[15px] font-medium text-foreground hover:text-accent"
                  >
                    {e.title || e.paper_id}
                    {e.librarySlug ? " ✓" : ""}
                  </Link>
                )}
                <p className="text-xs text-subtle">
                  {e.source}:{e.paper_id}
                  {provenanceLabel(e.provenance)
                    ? ` · ${provenanceLabel(e.provenance)}`
                    : ""}
                  {e.format ? ` · ${e.format}` : ""} ·{" "}
                  {new Date(e.opened_at).toLocaleString()}
                </p>
              </div>
              <button type="button" onClick={() => removeEntry(e.id)} className="shrink-0 text-xs text-accent underline">
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
