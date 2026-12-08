"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  url: string;
  onUrlChange: (v: string) => void;
  onSubmit: (value?: string) => void;
  loading: boolean;
  error: string | null;
  autoFocus?: boolean;
};

type Recent = {
  id: string;
  paper_id: string;
  title: string;
  opened_at: string;
  librarySlug: string | null;
  handoff_slug: string | null;
  deleted: boolean;
};

function recentHref(entry: Recent): string {
  const base = `/read/arxiv/${entry.paper_id}`;
  if (entry.librarySlug) return `${base}?d=${entry.librarySlug}`;
  if (entry.handoff_slug) return `${base}?h=${entry.handoff_slug}`;
  return base;
}

/** arXiv URL form, used on the landing header and in the reading toolbar. */
export default function UrlBar({
  url,
  onUrlChange,
  onSubmit,
  loading,
  error,
  autoFocus = false,
}: Props) {
  const [recents, setRecents] = useState<Recent[]>([]);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Recents come from signed-in history; anonymous visitors simply never see
  // the section (the API 401s). Fetched lazily on first focus, not on mount.
  const loadRecents = () => {
    fetch("/api/history", { headers: { Accept: "application/json" } })
      .then(async (res) => {
        if (!res.ok) return;
        const body = (await res.json()) as { entries?: Recent[] };
        setRecents((body.entries ?? []).slice(0, 6));
      })
      .catch(() => {
        // Non-fatal: the form still works without recents.
      });
  };

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const pick = (entry: Recent) => {
    if (entry.deleted) return;
    const target = recentHref(entry);
    onUrlChange(target);
    setOpen(false);
    onSubmit(target);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setOpen(false);
          onSubmit();
        }}
        className="flex gap-2"
      >
        <input
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          onFocus={() => {
            if (recents.length === 0) loadRecents();
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
          placeholder="https://arxiv.org/abs/2401.12345"
          autoFocus={autoFocus}
          className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface-raised px-3 text-sm text-foreground shadow-sm transition-colors placeholder:text-subtle hover:border-border-strong focus:border-accent"
          aria-label="arXiv URL"
        />
        <button
          type="submit"
          disabled={loading || !url.trim()}
          className="h-10 rounded-lg border border-transparent bg-button px-4 text-sm font-medium text-button-foreground transition-colors hover:bg-button-hover disabled:cursor-not-allowed disabled:border-border disabled:bg-surface disabled:text-subtle disabled:hover:bg-surface"
        >
          {loading ? "Loading…" : "Open"}
        </button>
      </form>
      {open && recents.length > 0 && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-border bg-surface-raised shadow-xl">
          <p className="border-b border-border px-3 py-1.5 text-[11px] font-medium text-subtle">
            Recent
          </p>
          <ul className="max-h-64 overflow-y-auto">
            {recents.map((entry) =>
              entry.deleted ? (
                <li
                  key={entry.id}
                  className="flex min-w-0 flex-col gap-0.5 px-3 py-2"
                  title="This paper was deleted from your library. Its history entry is kept for your records."
                >
                  <span className="flex min-w-0 items-center gap-2 text-sm text-subtle">
                    <span className="truncate">{entry.title || entry.paper_id}</span>
                    <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide">
                      Deleted
                    </span>
                  </span>
                  <span className="text-[11px] text-subtle">
                    arXiv:{entry.paper_id} · {new Date(entry.opened_at).toLocaleDateString()}
                  </span>
                </li>
              ) : (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => pick(entry)}
                    className="flex w-full min-w-0 flex-col gap-0.5 px-3 py-2 text-left hover:bg-accent-soft"
                  >
                    <span className="truncate text-sm text-foreground">{entry.title || entry.paper_id}</span>
                    <span className="text-[11px] text-subtle">
                      arXiv:{entry.paper_id} · {new Date(entry.opened_at).toLocaleDateString()}
                    </span>
                  </button>
                </li>
              ),
            )}
          </ul>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
