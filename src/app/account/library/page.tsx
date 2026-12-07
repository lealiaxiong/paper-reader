"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Entry = {
  slug: string;
  arxivId: string;
  title: string;
  client: { name?: string; model?: string } | null;
  updatedAt: string;
};

export default function LibraryPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);

  async function load() {
    const res = await fetch("/api/library", { headers: { Accept: "application/json" } });
    if (res.ok) {
      const body = (await res.json()) as { entries?: Entry[] };
      setEntries(body.entries ?? []);
    }
    setLoaded(true);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/library", { headers: { Accept: "application/json" } });
      if (cancelled) return;
      if (res.ok) {
        const body = (await res.json()) as { entries?: Entry[] };
        setEntries(body.entries ?? []);
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function removeEntry(slug: string) {
    if (!window.confirm("Delete this paper from your library? Shared links to it will stop working. Papers others saved keep their own copy.")) return;
    await fetch(`/api/library/${encodeURIComponent(slug)}`, { method: "DELETE" });
    load();
  }

  return (
    <main className="mx-auto w-full max-w-[760px] px-4 pb-16 pt-10 sm:px-6">
      <Link href="/account" className="text-xs text-subtle hover:text-foreground">← Account</Link>
      <h1 className="mt-4 font-reading text-3xl font-semibold">Your library</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        PDF-only papers parsed with Agent Assist live here until you delete them.
        Shared links stop working when you delete an entry; copies others
        saved stay with them.
      </p>

      {!loaded ? (
        <p className="mt-8 text-sm text-muted">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="mt-8 text-sm text-muted">
          Nothing here yet. Publish a PDF-only paper while signed in and it&apos;s saved automatically.
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-border rounded-xl border border-border bg-surface">
          {entries.map((e) => (
            <li key={e.slug} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link
                  href={`/read/arxiv/${e.arxivId}?d=${e.slug}`}
                  className="block truncate font-reading text-[15px] font-medium text-foreground hover:text-accent"
                >
                  {e.title || e.arxivId}
                </Link>
                <p className="text-xs text-subtle">
                  arXiv:{e.arxivId}
                  {e.client?.model || e.client?.name ? ` · parsed by ${e.client?.model || e.client?.name}` : ""}
                </p>
              </div>
              <a
                href={`/read/arxiv/${e.arxivId}?d=${e.slug}`}
                className="shrink-0 rounded-lg border border-border px-3 py-1 text-xs"
              >
                Open
              </a>
              <button type="button" onClick={() => removeEntry(e.slug)} className="shrink-0 text-xs text-red-600 underline">
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
