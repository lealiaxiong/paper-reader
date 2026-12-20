"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FigureLanding, ReaderPayload, Figure } from "@/lib/types";
import type { CitationsByFigure } from "@/lib/figure-citations";
import FigureCard from "./FigureCard";
import { explanationNote } from "./FigureExplanation";
import Pill from "./Pill";

type Props = {
  data: ReaderPayload;
  activeParaId: string | null;
  activeFigureIds: Set<string>;
  citations: CitationsByFigure;
  /** Figure to focus in the landing paragraph's carousel after a text jump. */
  landing: FigureLanding | null;
  onJumpToParagraph: (paraId: string, figureId: string) => void;
};

/**
 * Below-xl persistent figure drawer: an always-mounted fixed bar so focus
 * changes never reflow the reading column. Shows the figure(s) cited by the
 * focused paragraph, or a browse entry when none is.
 *
 * When a paragraph is in focus, the sheet lists only the referenced
 * figures/tables — a "Show all n" toggle switches to browsing everything.
 * The sheet is a single vertical scroller (no nested carousel): the bar's
 * ‹ i/n › arrows cycle the referenced figures and scroll the sheet to the
 * matching card. A thumbnail in the bar shows the current figure at a glance.
 * The sheet scrolls to the current figure on open, on paragraph change, and
 * when the arrows move it — never in response to the user scrolling.
 */
export default function FigureSlot({ data, activeParaId, activeFigureIds, citations, landing, onJumpToParagraph }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [index, setIndex] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const rafRef = useRef(0);
  // Citation taps close the sheet first; the jump runs once the scroll lock
  // effect has cleaned up (see the effect after it).
  const pendingJumpRef = useRef<{ paraId: string; figureId: string } | null>(null);

  // Paragraph-scoped carousel (like the desktop sidebar): resets to the
  // first referenced figure when the focused paragraph changes, unless a text
  // jump names a preferred figure. The landing token lets render derivation
  // win over a stale index without a reset effect.
  const [carousel, setCarousel] = useState<{
    paraId: string | null;
    index: number;
    landing: FigureLanding | null;
  }>({
    paraId: activeParaId,
    index: 0,
    landing: null,
  });

  // "Show all" override, scoped to this paragraph: changing focus reverts to
  // the filtered view automatically.
  const [showAllFor, setShowAllFor] = useState<string | null>(null);

  const focused = [...activeFigureIds]
    .map((id) => data.figures.find((f) => f.id === id))
    .filter((f): f is Figure => !!f);
  const total = focused.length;
  const resolveCarouselIndex = (state: {
    paraId: string | null;
    index: number;
    landing: FigureLanding | null;
  }) => {
    if (landing && landing.paraId === activeParaId) {
      if (state.paraId === activeParaId && state.landing === landing) {
        return state.index;
      }
      const preferred = [...activeFigureIds].indexOf(landing.figureId);
      return preferred >= 0 ? preferred : 0;
    }
    return state.paraId === activeParaId ? state.index : 0;
  };
  const carouselIndex = resolveCarouselIndex(carousel);
  const clamped = total > 0 ? Math.min(carouselIndex, total - 1) : 0;
  const current = total > 0 ? focused[clamped] : null;
  const setCarouselIndex = (next: number) =>
    setCarousel({
      paraId: activeParaId,
      index: Math.max(0, Math.min(total - 1, next)),
      landing,
    });

  const showAll = !!current && showAllFor === activeParaId;
  const visible = showAll || !current ? data.figures : focused;

  // Track the card at the top of the sheet. In the filtered view the scroll
  // position also drives the bar carousel, so the arrows, the bar label, and
  // the sheet stay on the same figure.
  const filtered = !!current && !showAll;
  const measure = useCallback(() => {
    const list = sheetRef.current;
    if (!list || list.children.length === 0) return;
    const top = list.getBoundingClientRect().top;
    let best = 0;
    let bestDist = Infinity;
    Array.from(list.children).forEach((child, i) => {
      const dist = Math.abs(
        (child as HTMLElement).getBoundingClientRect().top - top,
      );
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    setIndex(best);
    if (filtered) {
      const clampedI = Math.max(0, Math.min(focused.length - 1, best));
      setCarousel((c) =>
        c.paraId === activeParaId &&
        c.index === clampedI &&
        c.landing === landing
          ? c
          : { paraId: activeParaId, index: clampedI, landing },
      );
    }
  }, [filtered, focused.length, activeParaId, landing]);

  // Scroll the sheet so a figure's card sits at the top. Stable identity: it
  // only touches the DOM, so it never re-triggers the sync effect.
  const scrollToFigure = useCallback((id: string) => {
    const list = sheetRef.current;
    if (!list) return;
    const el = list.querySelector<HTMLElement>(`#fig-${CSS.escape(id)}`);
    if (!el) return;
    const delta =
      el.getBoundingClientRect().top - list.getBoundingClientRect().top;
    // Instant jump — smooth scrolling flies past every figure in between.
    list.scrollTo({ top: list.scrollTop + delta - 8, behavior: "auto" });
  }, []);

  // The bar arrows move the carousel and, when the sheet is open, pull it to
  // the matching card.
  const goTo = (next: number) => {
    if (total === 0) return;
    const i = Math.max(0, Math.min(total - 1, next));
    setCarouselIndex(i);
    if (expanded) scrollToFigure(focused[i].id);
  };

  // Only the snapshot changes that should reposition the sheet: opening,
  // a new paragraph, or toggling "Show all". User scrolling updates the
  // carousel but must never yank the sheet, hence the anchor guard.
  const anchorRef = useRef<string | null>(null);
  useEffect(() => {
    if (!expanded) {
      anchorRef.current = null;
      return;
    }
    const anchor = `${activeParaId ?? ""}|${showAll}`;
    if (anchorRef.current !== anchor) {
      anchorRef.current = anchor;
      if (current) scrollToFigure(current.id);
    }
    const raf = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(raf);
  }, [activeParaId, expanded, showAll, current, scrollToFigure, measure]);

  const onScroll = () => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      measure();
    });
  };

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExpanded(false);
        toggleRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  // Freeze the page behind the open sheet: a stray swipe must not scroll the
  // paper (which would move the active paragraph and swap the open figure).
  // overflow:hidden covers mouse/trackpad; the touchmove guard covers iOS,
  // where the root can still rubber-band. Touches inside the sheet are left
  // alone so the strip and cards keep scrolling.
  useEffect(() => {
    if (!expanded) return;
    const root = document.documentElement;
    const body = document.body;
    const previousRootOverflow = root.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    const previousRootPaddingRight = root.style.paddingRight;
    // Removing the scrollbar widens the page; pad the gutter back so the
    // centered column does not shift when the sheet opens.
    const gutter = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    if (gutter > 0) root.style.paddingRight = `${gutter}px`;

    const onTouchMove = (e: TouchEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        e.preventDefault();
      }
    };
    document.addEventListener("touchmove", onTouchMove, { passive: false });

    return () => {
      root.style.overflow = previousRootOverflow;
      body.style.overflow = previousBodyOverflow;
      root.style.paddingRight = previousRootPaddingRight;
      document.removeEventListener("touchmove", onTouchMove);
    };
  }, [expanded]);

  // Citation jumps wait for the sheet to close so the scroll lock above has
  // released before we center the paragraph. Cleanups run before setups, so
  // by the time this effect fires the page can scroll again.
  useEffect(() => {
    if (expanded) return;
    const pending = pendingJumpRef.current;
    if (!pending) return;
    pendingJumpRef.current = null;
    onJumpToParagraph(pending.paraId, pending.figureId);
  }, [expanded, onJumpToParagraph]);

  if (data.figures.length === 0) return null;

  const label = current
    ? `${current.label}${total > 1 ? ` · ${clamped + 1} of ${total}` : ""}`
    : `Figures & tables (${data.figures.length})`;
  const summary = current
    ? current.caption || "Figure cited by this paragraph"
    : "Browse all figures and tables";
  const thumbUrl = current?.imageUrls?.[0] ?? current?.imageUrl ?? null;
  const hasExplanations = data.figures.some((figure) => !!figure.explanation);
  const hasAgentNotes =
    data.explanationSource === "byom" && hasExplanations;
  const noteAuthorLabel =
    data.explanationClient?.model ||
    data.explanationClient?.name ||
    "your model";

  return (
    <div
      ref={containerRef}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur xl:hidden"
      role="region"
      aria-label="Figures and tables"
    >
      {expanded && (
        <div id="figure-sheet" className="border-b border-border">
          <div className="flex items-center justify-between gap-3 px-4 pt-2.5">
            <span className="min-w-0 truncate font-sans text-xs font-semibold text-subtle">
              {current && !showAll
                ? `${total} ${total === 1 ? "figure" : "figures"} cited by this paragraph`
                : "All figures & tables"}
            </span>
            <div className="flex shrink-0 items-center gap-3">
              {(!current || showAll) && (
                <span
                  className="font-sans text-xs font-medium tabular-nums text-subtle"
                  aria-hidden="true"
                >
                  {index + 1} / {data.figures.length}
                </span>
              )}
              {current && (
                <button
                  type="button"
                  onClick={() => setShowAllFor(showAll ? null : activeParaId)}
                  className="font-sans text-xs font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:text-accent-strong"
                >
                  {showAll ? `Only cited (${total})` : `Show all ${data.figures.length}`}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  toggleRef.current?.focus();
                }}
                aria-label="Close figures"
                title="Close"
                className="-mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-accent-soft hover:text-foreground"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
          </div>
          {hasAgentNotes ? (
            <div className="px-4 pt-1.5">
              <Pill
                title={`“In short” figure notes provided by ${noteAuthorLabel}`}
              >
                Notes by {noteAuthorLabel}
              </Pill>
            </div>
          ) : (
            hasExplanations && (
              <p className="px-4 pt-1 font-sans text-[11px] leading-tight text-subtle">
                {explanationNote(data.explanationSource)}
              </p>
            )
          )}
          {/* One vertical scroller for the whole sheet — no nested horizontal
              carousel and no per-card scroll, so a single gesture always does
              the same thing. Height is capped below the sticky header. */}
          <div
            ref={sheetRef}
            onScroll={onScroll}
            className="max-h-[calc(100dvh-var(--header-height)-8.5rem-env(safe-area-inset-bottom))] space-y-3 overflow-y-auto overscroll-contain px-4 pb-3 pt-2"
          >
            {visible.map((f) => (
              <div
                key={f.id}
                className="mx-auto w-full max-w-[480px]"
              >
                <FigureCard
                  figure={f}
                  arxivId={data.sourceId}
                  explanationSource={data.explanationSource}
                  active={activeFigureIds.has(f.id)}
                  citations={citations[f.id] ?? []}
                  activeParaId={activeParaId}
                  onJumpToParagraph={(paraId) => {
                    if (!expanded) {
                      onJumpToParagraph(paraId, f.id);
                      return;
                    }
                    pendingJumpRef.current = { paraId, figureId: f.id };
                    setExpanded(false);
                  }}
                  compact
                />
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex h-14 items-stretch">
        {total > 1 && (
          <button
            type="button"
            onClick={() => goTo(clamped - 1)}
            disabled={clamped === 0}
            aria-label="Previous figure cited by this paragraph"
            className="w-12 shrink-0 text-xl text-accent disabled:cursor-not-allowed disabled:opacity-30"
          >
            ‹
          </button>
        )}
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls="figure-sheet"
          className="flex min-w-0 flex-1 items-center gap-2.5 pl-2 pr-2.5 text-left"
        >
          {/* 40px preview of the current figure. Tables and PDF crops get an
              icon: rasterising them at this size is illegible and streaming a
              PDF crop for a thumbnail is not worth it. */}
          <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-md border border-media-border bg-media text-media-foreground/60">
            {thumbUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumbUrl}
                alt=""
                className="h-full w-full object-contain"
                loading="lazy"
              />
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {current?.tableHtml ? (
                  <>
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <path d="M3 10h18M9 4v16" />
                  </>
                ) : current?.pdfPage ? (
                  <>
                    <rect x="5" y="3" width="14" height="18" rx="2" />
                    <path d="M9 8h6M9 12h6M9 16h4" />
                  </>
                ) : (
                  <>
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <path d="m4 17 5-5 4 4 3-3 4 4" />
                  </>
                )}
              </svg>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-sans text-xs font-semibold text-accent">
              {label}
            </span>
            <span className="mt-0.5 block truncate font-sans text-[12px] leading-tight text-muted">
              {summary}
            </span>
          </span>
          <span
            className="ml-1 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-surface text-muted"
            aria-hidden="true"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={expanded ? "m6 9 6 6 6-6" : "m6 15 6-6 6 6"} />
            </svg>
          </span>
          <span className="sr-only">
            {expanded ? "Collapse figures" : "Expand figures"}
          </span>
        </button>
        {total > 1 && (
          <button
            type="button"
            onClick={() => goTo(clamped + 1)}
            disabled={clamped === total - 1}
            aria-label="Next figure cited by this paragraph"
            className="w-12 shrink-0 text-xl text-accent disabled:cursor-not-allowed disabled:opacity-30"
          >
            ›
          </button>
        )}
      </div>
    </div>
  );
}
