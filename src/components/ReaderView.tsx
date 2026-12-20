"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  parseReaderPath,
  parseSourceInput,
  sourcePath,
  type SourceId,
} from "@/lib/sources";
import type { FigureLanding, ReaderPayload } from "@/lib/types";
import {
  mergeGlosses,
  readGlossMirror,
  writeGlossMirror,
} from "@/lib/gloss-merge";
import { buildFigureCitations } from "@/lib/figure-citations";
import FigureSidebar from "./FigureSidebar";
import FigureSlot from "./FigureSlot";
import PdfPane from "./PdfPane";
import HomeHeader from "./HomeHeader";
import ReaderBody from "./ReaderBody";
import ReaderToc from "./ReaderToc";
import ReaderToolbar from "./ReaderToolbar";
import SiteFooter from "./SiteFooter";

type Props = {
  source: SourceId;
  sourceId: string;
  handoffSlug?: string;
  glossSlug?: string;
  librarySlug?: string;
};

function readApiError(json: unknown): {
  message: string;
  code: string | null;
  docUrl: string | null;
  arxivId: string | null;
} {
  if (json && typeof json === "object" && "error" in json) {
    const error = (json as { error?: unknown }).error;
    if (typeof error === "string") {
      return { message: error, code: null, docUrl: null, arxivId: null };
    }
    if (error && typeof error === "object") {
      const object = error as Record<string, unknown>;
      const stringField = (key: string) =>
        typeof object[key] === "string" ? (object[key] as string) : null;
      return {
        message: stringField("message") ?? "Request failed",
        code: stringField("code"),
        docUrl: stringField("docUrl"),
        arxivId: stringField("arxivId"),
      };
    }
  }
  return { message: "Request failed", code: null, docUrl: null, arxivId: null };
}

export default function ReaderView({ source, sourceId, handoffSlug, glossSlug, librarySlug }: Props) {
  const router = useRouter();
  // M9 kill switch (default ON): hides the PDF surface, reading unaffected.
  const pdfPaneEnabled = process.env.NEXT_PUBLIC_ENABLE_PDF_PANE !== "false";
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorArxivId, setErrorArxivId] = useState<string | null>(null);
  const [data, setData] = useState<ReaderPayload | null>(null);
  const [handoffExpiresAt, setHandoffExpiresAt] = useState<string | null>(null);
  const [handoffCreatedAt, setHandoffCreatedAt] = useState<string | null>(null);
  const [glossExpiresAt, setGlossExpiresAt] = useState<string | null>(null);
  const [libraryOwned, setLibraryOwned] = useState(false);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfFollow, setPdfFollow] = useState(true);
  const [handoffClient, setHandoffClient] = useState<{
    name?: string;
    model?: string;
    skillVersion?: string;
  } | null>(null);
  const [activeParaId, setActiveParaId] = useState<string | null>(null);
  // Last figure -> text jump; tells the sidebar/drawer which figure to focus
  // when the landing paragraph cites more than one.
  const [figureLanding, setFigureLanding] = useState<FigureLanding | null>(null);
  // TOC collapse lives here because the reading column reserves a left rail
  // for it at xl; the nav itself is fixed-positioned.
  const [tocCollapsed, setTocCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("paper-reader:toc-collapsed") === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const controller = new AbortController();
    window.scrollTo(0, 0);
    // Auth state gates the Save control only; reading never depends on it.
    const configured = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    );
    (async () => {
      if (!configured) return;
      try {
        const res = await fetch("/api/account", {
          headers: { Accept: "application/json" },
        });
        if (!controller.signal.aborted) setSignedIn(res.ok);
      } catch {
        // Offline: treat as logged out (Save prompts sign-in anyway).
        if (!controller.signal.aborted) setSignedIn(false);
      }
    })();

    (async () => {
      try {
        const res =
          handoffSlug
            ? await fetch(`/api/handoff/${encodeURIComponent(handoffSlug)}`, {
                headers: { Accept: "application/json" },
                signal: controller.signal,
              })
            : librarySlug
              ? await fetch(`/api/library/${encodeURIComponent(librarySlug)}`, {
                  headers: { Accept: "application/json" },
                  signal: controller.signal,
                })
              : await fetch("/api/fetch", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ source, id: sourceId }),
                  signal: controller.signal,
                });

        let json: unknown;
        try {
          json = await res.json();
        } catch {
          throw new Error(`Request failed (${res.status})`);
        }

        if (!res.ok) {
          const apiError = readApiError(json);
          if (!controller.signal.aborted) {
            setError(apiError.message || `Request failed (${res.status})`);
            setErrorCode(apiError.code);
            setErrorArxivId(apiError.arxivId);
          }
          return;
        }
        if (controller.signal.aborted) return;

        const payload = json as {
          data?: ReaderPayload;
          arxivId?: string;
          expiresAt?: string;
          createdAt?: string;
          owned?: boolean;
          client?: {
            name?: string;
            model?: string;
            skillVersion?: string;
          };
        };

        if (librarySlug) {
          if (payload.arxivId !== sourceId) {
            throw new Error("This reading link is for a different paper.");
          }
          if (!payload.data) throw new Error("This reading link has no content yet.");
          setHandoffCreatedAt(payload.createdAt ?? null);
          setHandoffClient(payload.client ?? null);
          setLibraryOwned(payload.owned === true);
        }
        if (handoffSlug) {
          if (payload.arxivId !== sourceId) {
            throw new Error("This reading link is for a different paper.");
          }
          if (!payload.data) throw new Error("This reading link has no content yet.");
          setHandoffExpiresAt(payload.expiresAt ?? null);
          setHandoffCreatedAt(payload.createdAt ?? null);
          setHandoffClient(payload.client ?? null);
        }

        if (!payload.data) throw new Error("The paper payload is missing.");

        // Agent Assist handoff/library papers carry their own explanations
        // inline; attribute them to the publisher's model, not Muse Ember.
        let rendered: ReaderPayload = payload.data;
        if (
          (handoffSlug || librarySlug) &&
          rendered.figures.some((f) => f.explanation) &&
          rendered.explanationSource !== "byom"
        ) {
          rendered = { ...rendered, explanationSource: "byom" as const };
        }

        // Gloss overlay: an explicit ?e= overlay is fetched and merged
        // (overlay wins); when it is missing/expired, or when there is no
        // ?e= at all, the localStorage mirror (written on first overlay
        // view) keeps the glosses available. Mirror applies to the
        // deterministic reader only, never to handoff payloads.
        if (glossSlug) {
          try {
            const glossRes = await fetch(
              `/api/gloss/${encodeURIComponent(glossSlug)}`,
              { headers: { Accept: "application/json" }, signal: controller.signal },
            );
            if (glossRes.ok) {
              const glossJson = (await glossRes.json()) as {
                explanations?: Record<string, string>;
                arxivId?: string;
                expiresAt?: string;
                client?: {
                  name?: string;
                  model?: string;
                  skillVersion?: string;
                };
              };
              if (glossJson.arxivId === sourceId && glossJson.expiresAt) {
                setGlossExpiresAt(glossJson.expiresAt);
              }
              if (
                glossJson.arxivId === sourceId &&
                glossJson.explanations &&
                Object.keys(glossJson.explanations).length > 0
              ) {
                rendered = mergeGlosses(rendered, glossJson.explanations);
                if (glossJson.client) {
                  rendered = { ...rendered, explanationClient: glossJson.client };
                }
                if (!handoffSlug) writeGlossMirror(sourceId, glossJson.explanations);
              }
            } else if (!handoffSlug) {
              const mirror = readGlossMirror(sourceId);
              if (mirror) rendered = mergeGlosses(rendered, mirror.explanations);
            }
          } catch (err) {
            if (controller.signal.aborted) throw err;
            if (!handoffSlug) {
              const mirror = readGlossMirror(sourceId);
              if (mirror) rendered = mergeGlosses(rendered, mirror.explanations);
            }
          }
        } else if (!handoffSlug) {
          const mirror = readGlossMirror(sourceId);
          if (mirror) rendered = mergeGlosses(rendered, mirror.explanations);
        }

        if (controller.signal.aborted) return;
        setData(rendered);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Network error");
        setErrorCode(null);
        setErrorArxivId(null);
        setData(null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [source, sourceId, handoffSlug, glossSlug, librarySlug]);

  const forkLibrary = useCallback(async () => {
    if (!librarySlug) return;
    const res = await fetch(`/api/library/${encodeURIComponent(librarySlug)}`, {
      method: "POST",
    });
    if (res.ok) {
      const body = (await res.json()) as { url?: string };
      if (body.url) router.push(body.url);
    }
  }, [librarySlug, router]);

  const deleteLibrary = useCallback(async () => {
    if (!librarySlug) return;
    if (!window.confirm("Delete this paper from your library? Shared links to it will stop working.")) return;
    const res = await fetch(`/api/library/${encodeURIComponent(librarySlug)}`, { method: "DELETE" });
    if (res.ok) router.push("/");
  }, [librarySlug, router]);

  const changeUrl = useCallback((value: string) => {
    setUrl(value);
    setError(null);
  }, []);

  const openPaper = useCallback(
    (input?: string): boolean => {
      const target = (input ?? url).trim();
      if (!target) {
        setError("Paste an arXiv link to open a paper.");
        return false;
      }
      // A history pick passes the full Paper Reader read path (including
      // ?d=/?h=); navigate to it directly instead of re-parsing it as an
      // arXiv URL, which would drop the library/handoff query.
      const readerPath = parseReaderPath(target);
      if (readerPath) {
        setError(null);
        setUrl("");
        router.push(readerPath);
        return true;
      }
      const ref = parseSourceInput(target);
      if (!ref) {
        setError("That doesn't look like a supported paper link.");
        return false;
      }
      setError(null);
      setUrl("");
      router.push(sourcePath(ref));
      return true;
    },
    [url, router],
  );

  const goHome = useCallback(() => {
    router.push("/");
  }, [router]);

  const toggleToc = useCallback(() => {
    setTocCollapsed((collapsed) => {
      const next = !collapsed;
      try {
        window.localStorage.setItem(
          "paper-reader:toc-collapsed",
          next ? "1" : "0",
        );
      } catch {
        // Non-fatal: preference simply won't persist.
      }
      return next;
    });
  }, []);

  const activeFigureIds = useMemo(
    () =>
      new Set<string>(
        activeParaId ? (data?.paraFigureMap[activeParaId] ?? []) : [],
      ),
    [activeParaId, data],
  );

  const activeSectionId = useMemo(() => {
    if (!data || !activeParaId) return null;
    const paragraphs = data.paragraphs;
    const activeIndex = paragraphs.findIndex((p) => p.id === activeParaId);
    if (activeIndex < 0) return null;
    let current: string | null = null;
    for (const section of data.sections ?? []) {
      const sectionIndex = paragraphs.findIndex(
        (p) => p.id === section.paragraphId,
      );
      if (sectionIndex >= 0 && sectionIndex <= activeIndex) {
        current = section.id;
      }
    }
    return current;
  }, [activeParaId, data]);

  const figureCitations = useMemo(
    () => (data ? buildFigureCitations(data) : {}),
    [data],
  );

  const jumpToFigureParagraph = useCallback((paraId: string, figureId: string) => {
    setFigureLanding({ paraId, figureId });
    setActiveParaId(paraId);
    const el = document.getElementById(`para-${paraId}`);
    if (!el) return;
    // Center the paragraph so ReaderBody's center-based detection lands on
    // it; scroll directly instead of scrollIntoView so scroll-margin does not
    // pull the target off-center.
    const rect = el.getBoundingClientRect();
    const targetCenter = rect.top + rect.height / 2;
    const top = window.scrollY + targetCenter - window.innerHeight / 2;
    window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
    el.focus({ preventScroll: true });
  }, []);

  if (!data) {
    const showExpired =
      Boolean(handoffSlug) && !loading && errorCode === "HANDOFF_EXPIRED";
    return (
      <div className="min-h-full">
        <HomeHeader
          url={url}
          onUrlChange={changeUrl}
          onSubmit={(value) => {
            openPaper(value);
          }}
          loading={loading}
          error={handoffSlug ? null : error}
          onHome={goHome}
        />
        {loading ? (
          <div
            role="status"
            aria-live="polite"
            className="mx-auto flex max-w-[650px] flex-col items-center px-4 py-24 text-center"
          >
            <div
              className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-accent"
              aria-hidden="true"
            />
            <p className="mt-4 text-sm font-medium text-foreground">
              Fetching the paper…
            </p>
            <p className="mt-1 max-w-sm text-sm leading-relaxed text-subtle">
              Parsing the paper and linking figures to the paragraphs that cite
              them.
            </p>
          </div>
        ) : (
          <div className="mx-auto max-w-[650px] px-4 py-24 text-center">
            <p className="font-reading text-lg font-semibold text-foreground">
              {handoffSlug
                ? showExpired
                  ? "This reading link has expired."
                  : "We couldn't open this reading link."
                : "We couldn't open this paper."}
            </p>
            {handoffSlug ? (
              <div className="mx-auto mt-3 max-w-md rounded-xl border border-border bg-surface-raised px-4 py-3 text-sm leading-relaxed text-muted">
                <p>
                  {showExpired
                    ? `This was a private link to a PDF-only paper, read by the publisher's agent instead of Paper Reader's server. It expires after a few hours. To read the paper again, follow the guide to set up your own agent and create a fresh link.`
                    : error ?? "Something went wrong while opening this reading link."}
                </p>
                <p className="mt-3 flex flex-wrap items-center justify-center gap-3">
                  <Link
                    href="/docs/agent-assist"
                    className="inline-flex items-center rounded-full border border-accent/30 bg-accent px-4 py-2 font-medium text-white transition-colors hover:bg-accent-strong"
                  >
                    See how to create a new link
                  </Link>
                  <a
                    href={`https://arxiv.org/pdf/${sourceId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent underline decoration-accent/40 underline-offset-2 hover:text-accent-strong"
                  >
                    Open the original PDF
                  </a>
                </p>
              </div>
            ) : (
              errorCode === "NO_HTML_AVAILABLE" &&
              errorArxivId && (
                <p className="mx-auto mt-3 max-w-md rounded-xl border border-border bg-surface-raised px-4 py-3 text-sm leading-relaxed text-muted">
                  arXiv:{errorArxivId} appears to be PDF-only. It can still be
                  read with Agent Assist.{" "}
                  <Link
                    href="/docs/agent-assist"
                    className="text-accent underline decoration-accent/40 underline-offset-2 hover:text-accent-strong"
                  >
                    Read the Agent Assist guide
                  </Link>
                  .
                </p>
              )
            )}
            <p className="mt-2 text-sm leading-relaxed text-subtle">
              Try another link above, or{" "}
              <Link
                href="/"
                className="text-accent underline decoration-accent/40 underline-offset-2 hover:text-accent-strong"
              >
                return home
              </Link>
              .
            </p>
          </div>
        )}
      </div>
    );
  }

  // The TOC renders only at xl with at least two sections; reserve its rail
  // only when it is actually there, so the paper column never runs under it.
  const tocVisible = (data.sections?.length ?? 0) >= 2;

  return (
    <div
      className={`flex min-h-full flex-col ${
        // The fixed figure drawer sits over the page bottom below xl. Pad the
        // whole column (not just <main>) so the footer clears it too.
        data.figures.length > 0
          ? "pb-[calc(3.5rem+env(safe-area-inset-bottom))] xl:pb-0"
          : ""
      }`}
    >
      <a
        href="#paper"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:border focus:border-border focus:bg-surface-raised focus:px-3 focus:py-2 focus:text-sm focus:text-foreground focus:shadow-lg"
      >
        Skip to paper
      </a>

      <ReaderToolbar
        data={data}
        url={url}
        onUrlChange={changeUrl}
        onSubmit={openPaper}
        loading={loading}
        error={error}
        onHome={goHome}
        handoffExpiresAt={handoffExpiresAt}
        handoffCreatedAt={handoffCreatedAt}
        client={handoffClient}
        library={Boolean(librarySlug)}
        libraryOwned={libraryOwned}
        signedIn={signedIn}
        onForkLibrary={librarySlug && !libraryOwned ? forkLibrary : undefined}
        onDeleteLibrary={librarySlug && libraryOwned ? deleteLibrary : undefined}
        pdfOpen={pdfOpen}
        onTogglePdf={pdfPaneEnabled ? () => setPdfOpen((v) => !v) : undefined}
      />

      <ReaderToc
        sections={data.sections ?? []}
        activeSectionId={activeSectionId}
        hasReferences={Boolean(data.bibliography?.length)}
        collapsed={tocCollapsed}
        onToggle={toggleToc}
      />

      <main
        className={`mx-auto w-full max-w-[1720px] xl:items-stretch ${
          // Left rail matching the fixed TOC (16px inset + 160px nav). The
          // paper column has its own px-4, which supplies the visual gap.
          // Collapsed, the nav shrinks to its toggle label.
          tocVisible
            ? tocCollapsed
              ? "xl:pl-24 xl:pr-4"
              : "xl:pl-44 xl:pr-4"
            : "xl:px-4"
        } ${
          pdfOpen
            ? data.figures.length > 0
              ? "xl:grid xl:grid-cols-[minmax(0,650px)_minmax(0,360px)_minmax(0,420px)] xl:justify-center xl:gap-6"
              : "xl:grid xl:grid-cols-[minmax(0,650px)_minmax(0,420px)] xl:justify-center xl:gap-6"
            : data.figures.length > 0
              ? "xl:grid xl:grid-cols-[minmax(0,650px)_minmax(0,360px)] xl:justify-center xl:gap-6"
              : ""
        }`}
      >
        <ReaderBody
          data={data}
          activeParaId={activeParaId}
          onActiveParaChange={setActiveParaId}
        />
        {data.figures.length > 0 && (
          <FigureSidebar
            data={data}
            activeParaId={activeParaId}
            activeFigureIds={activeFigureIds}
            citations={figureCitations}
            landing={figureLanding}
            onJumpToParagraph={jumpToFigureParagraph}
          />
        )}
        {pdfPaneEnabled && pdfOpen && (
          <PdfPane
            key={sourceId}
            arxivId={sourceId}
            data={data}
            activeParaId={activeParaId}
            follow={pdfFollow}
            handoffExpiresAt={handoffExpiresAt}
            glossExpiresAt={glossExpiresAt}
            onFollowChange={setPdfFollow}
            onClose={() => setPdfOpen(false)}
          />
        )}
        <FigureSlot
          data={data}
          activeParaId={activeParaId}
          activeFigureIds={activeFigureIds}
          citations={figureCitations}
          landing={figureLanding}
          onJumpToParagraph={jumpToFigureParagraph}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
