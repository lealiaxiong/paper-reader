"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadPdfDocument, loadPdfLib } from "@/lib/pdf-document";
import { buildPageMap } from "@/lib/pdf-page-map";
import type { ReaderPayload } from "@/lib/types";

type Props = {
  arxivId: string;
  data: ReaderPayload;
  activeParaId: string | null;
  follow: boolean;
  handoffExpiresAt?: string | null;
  glossExpiresAt?: string | null;
  onFollowChange: (follow: boolean) => void;
  onClose: () => void;
};

type RenderTask = { cancel: () => void };

function paragraphTexts(data: ReaderPayload): { id: string; text: string }[] {
  return data.paragraphs.map((p) => ({
    id: p.id,
    text: p.html.replace(/@@K\d+@@/g, " ").replace(/<[^>]+>/g, " "),
  }));
}

/**
 * In-app PDF pane (M5): renders the original PDF beside the reflowed text so
 * readers can verify what the model produced. Page sync is derived
 * deterministically from paragraph text vs per-page PDF text — the model
 * never supplies page numbers. Degrades to an error + Open-original link
 * when the PDF cannot be streamed.
 */
export default function PdfPane({
  arxivId,
  data,
  activeParaId,
  follow,
  handoffExpiresAt,
  glossExpiresAt,
  onFollowChange,
  onClose,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [page, setPage] = useState(1);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [pageMap, setPageMap] = useState<Record<string, number>>({});
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const docRef = useRef<Awaited<ReturnType<typeof loadPdfDocument>> | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const detailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detailCloseRef = useRef<HTMLButtonElement>(null);
  const detailRenderRef = useRef<RenderTask | null>(null);

  // Load the shared document once and derive the page map from per-page text.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const lib = await loadPdfLib();
        if (cancelled) return;
        const doc = await loadPdfDocument(lib, arxivId);
        docRef.current = doc;
        if (cancelled) return;
        setNumPages(doc.numPages);
        const texts: string[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const pdfPage = await doc.getPage(n);
          const content = await pdfPage.getTextContent();
          texts.push(
            content.items
              .map((item) => ("str" in item ? item.str : ""))
              .join(" "),
          );
          if (cancelled) return;
        }
        setPageMap(buildPageMap(paragraphTexts(data), texts));
        if (!cancelled) setReady(true);
      } catch {
        if (!cancelled) {
          setReady(false);
          setFailed(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arxivId]);

  // Reader → PDF sync at page granularity. Adjusting state during render
  // (React's derived-state pattern) avoids an extra effect + cascade.
  const [syncedPara, setSyncedPara] = useState<string | null>(null);
  const [mapSynced, setMapSynced] = useState(false);
  const mappedPage =
    follow && activeParaId ? pageMap[activeParaId] : undefined;
  if (mappedPage && (!mapSynced || syncedPara !== activeParaId)) {
    setMapSynced(true);
    setSyncedPara(activeParaId);
    if (mappedPage !== page) setPage(mappedPage);
  } else if (activeParaId !== syncedPara) {
    setSyncedPara(activeParaId);
  }

  // Render the current page.
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const display = canvasRef.current;
      const doc = docRef.current;
      if (!display || !doc) return;
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled || !canvasRef.current) return;
        const scale = 2;
        const viewport = pdfPage.getViewport({ scale });
        const offscreen = document.createElement("canvas");
        offscreen.width = Math.ceil(viewport.width);
        offscreen.height = Math.ceil(viewport.height);
        const task = pdfPage.render({ canvas: offscreen, viewport });
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;
        display.width = offscreen.width;
        display.height = offscreen.height;
        const ctx = display.getContext("2d");
        if (!ctx) throw new Error("no 2d context");
        ctx.drawImage(offscreen, 0, 0);
      } catch {
        if (!cancelled) {
          setReady(false);
          setFailed(true);
        }
      }
    };
    if (docRef.current && numPages !== null) void render();
    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // Ignore cancellation races.
      }
    };
  }, [page, numPages, ready]);

  // Lightbox detail render (higher scale, same page).
  useEffect(() => {
    if (!lightboxOpen) return;
    let cancelled = false;
    detailCloseRef.current?.focus();
    const render = async () => {
      const display = detailCanvasRef.current;
      const doc = docRef.current;
      if (!display || !doc) return;
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled || !detailCanvasRef.current) return;
        const viewport = pdfPage.getViewport({ scale: 3 });
        const offscreen = document.createElement("canvas");
        offscreen.width = Math.ceil(viewport.width);
        offscreen.height = Math.ceil(viewport.height);
        const task = pdfPage.render({ canvas: offscreen, viewport });
        detailRenderRef.current = task;
        await task.promise;
        if (cancelled) return;
        display.width = offscreen.width;
        display.height = offscreen.height;
        const ctx = display.getContext("2d");
        if (!ctx) throw new Error("no 2d context");
        ctx.drawImage(offscreen, 0, 0);
      } catch {
        // Keep the pane's error handling as the source of truth.
      }
    };
    void render();
    return () => {
      cancelled = true;
      try {
        detailRenderRef.current?.cancel();
      } catch {
        // Ignore cancellation races.
      }
    };
  }, [lightboxOpen, page]);

  // Lightbox keyboard: Escape closes the lightbox only (the pane's own
  // Escape is suppressed while open); arrows page within the lightbox.
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
      if (e.key === "ArrowLeft") setPage((p) => Math.max(1, p - 1));
      if (e.key === "ArrowRight") {
        setPage((p) => (numPages ? Math.min(numPages, p + 1) : p));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen, numPages]);

  useEffect(() => {
    closeRef.current?.focus();
    // Escape closes the pane, but not while the lightbox overlays it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !lightboxOpen) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen, onClose]);

  const expiry = glossExpiresAt ?? handoffExpiresAt;
  const go = useCallback(
    (next: number) => {
      if (numPages) setPage(Math.max(1, Math.min(numPages, next)));
    },
    [numPages],
  );

  return (
    <div
      // Docked third column at xl (static grid item), full-screen sheet below.
      className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-border bg-background shadow-2xl sm:w-[480px] xl:static xl:z-auto xl:w-auto xl:border-l xl:shadow-none xl:sticky xl:top-[calc(var(--header-height)+1rem)] xl:max-h-[calc(100dvh-var(--header-height)-2rem)]"
      role="dialog"
      aria-label="Original PDF"
      aria-modal="false"
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") setPage((p) => Math.max(1, p - 1));
        if (e.key === "ArrowRight") {
          setPage((p) => (numPages ? Math.min(numPages, p + 1) : p));
        }
      }}
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <h2 className="font-sans text-sm font-semibold text-foreground">Original PDF</h2>
        <span className="text-xs text-subtle" aria-live="polite">
          {numPages ? `Page ${page} / ${numPages}` : "Loading…"}
        </span>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close PDF pane"
          className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-raised text-muted hover:text-foreground"
        >
          ✕
        </button>
      </div>
      <div className="flex items-center gap-3 border-b border-border px-4 py-2">
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => onFollowChange(e.target.checked)}
            className="h-3.5 w-3.5 accent-accent"
          />
          Follow
        </label>
        <a
          href={`https://arxiv.org/pdf/${arxivId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-accent underline decoration-accent/40 underline-offset-2 hover:text-accent-strong"
        >
          Open original PDF
        </a>
      </div>

      {expiry && (
        <p className="px-4 pt-2 text-[11px] text-subtle">
          This private link expires {new Date(expiry).toISOString().replace("T", " ").slice(0, 16)} UTC.
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {failed ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-foreground">The PDF could not be loaded.</p>
            <p className="mt-1 max-w-xs text-sm text-muted">
              You can still read the reflowed text, or open the original file directly.
            </p>
            <a
              href={`https://arxiv.org/pdf/${arxivId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center rounded-full border border-accent/30 bg-accent px-4 py-2 text-sm font-medium text-white"
            >
              Open the original PDF
            </a>
          </div>
        ) : (
          <div
            role="button"
            tabIndex={ready && !failed ? 0 : undefined}
            onClick={() => {
              if (ready && !failed) setLightboxOpen(true);
            }}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && ready && !failed) {
                e.preventDefault();
                setLightboxOpen(true);
              }
            }}
            aria-label="Expand PDF page"
            title={ready && !failed ? "Click to expand page" : undefined}
            className={
              ready && !failed
                ? "cursor-zoom-in transition-opacity hover:opacity-95"
                : ""
            }
          >
            <canvas
              ref={canvasRef}
              aria-label={`PDF page ${page}`}
              role="img"
              className={
                ready
                  ? "mx-auto w-full max-w-full shadow pointer-events-none"
                  : "h-64 w-full animate-pulse rounded bg-media"
              }
            />
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-border px-4 py-3">
        <button
          type="button"
          onClick={() => go(page - 1)}
          disabled={page <= 1}
          aria-label="Previous PDF page"
          className="rounded-lg border border-border px-3 py-1.5 text-sm text-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          ‹ Prev
        </button>
        <span className="text-xs tabular-nums text-subtle">
          {numPages ? `${page} / ${numPages}` : "…"}
        </span>
        <button
          type="button"
          onClick={() => go(page + 1)}
          disabled={numPages ? page >= numPages : true}
          aria-label="Next PDF page"
          className="rounded-lg border border-border px-3 py-1.5 text-sm text-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next ›
        </button>
      </div>

      {lightboxOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-y-auto overscroll-contain bg-black/70 p-2 backdrop-blur-sm dark:bg-black/80 sm:p-4"
            onClick={() => setLightboxOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label={`PDF page ${page}`}
          >
            <div
              className="relative flex h-full max-h-full w-full flex-col rounded-xl border border-border bg-surface-raised p-3 text-foreground shadow-2xl sm:p-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-muted">
                  Page {page}{numPages ? ` / ${numPages}` : ""}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setZoomed((z) => !z)}
                    aria-pressed={zoomed}
                    aria-label={zoomed ? "Fit page to screen" : "Zoom page for reading"}
                    title={zoomed ? "Fit page to screen" : "Zoom page for reading"}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      zoomed
                        ? "border-accent bg-accent text-white"
                        : "border-border bg-surface-raised text-muted hover:text-foreground"
                    }`}
                  >
                    {zoomed ? "Fit" : "Zoom"}
                  </button>
                  <button
                    ref={detailCloseRef}
                    type="button"
                    onClick={() => setLightboxOpen(false)}
                    aria-label="Close PDF lightbox"
                    className="grid h-10 w-10 place-items-center rounded-full bg-button text-button-foreground shadow-sm transition-opacity hover:opacity-85"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="flex min-h-0 w-full flex-1 overflow-auto rounded-lg bg-media p-2">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoomed((z) => !z);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setZoomed((z) => !z);
                    }
                  }}
                  aria-label={zoomed ? "Fit PDF page to screen" : "Zoom PDF page for reading"}
                  title={zoomed ? "Click to fit to screen" : "Click to zoom for reading"}
                  className={`${zoomed ? "m-auto" : "m-auto flex h-full items-center"} ${zoomed ? "cursor-zoom-out" : "cursor-zoom-in"}`}
                >
                  <canvas
                    ref={detailCanvasRef}
                    aria-label={`PDF page ${page} (expanded)`}
                    role="img"
                    className={
                      ready
                        ? zoomed
                          ? "shadow pointer-events-none"
                          : "mx-auto max-h-full w-auto max-w-full shadow pointer-events-none"
                        : "h-64 w-full animate-pulse"
                    }
                  />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => go(page - 1)}
                  disabled={page <= 1}
                  aria-label="Previous PDF page"
                  className="rounded-lg border border-border px-3 py-1.5 text-sm text-muted disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ‹ Prev
                </button>
                <a
                  href={`https://arxiv.org/pdf/${arxivId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-accent underline decoration-accent/40 underline-offset-2 hover:text-accent-strong"
                >
                  Open original PDF
                </a>
                <button
                  type="button"
                  onClick={() => go(page + 1)}
                  disabled={numPages ? page >= numPages : true}
                  aria-label="Next PDF page"
                  className="rounded-lg border border-border px-3 py-1.5 text-sm text-muted disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next ›
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
