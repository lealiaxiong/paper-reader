"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReaderPayload, Figure } from "@/lib/types";
import FigureCard from "./FigureCard";
import { explanationNote } from "./FigureExplanation";
import Pill from "./Pill";

type Props = {
  data: ReaderPayload;
  activeParaId: string | null;
  activeFigureIds: Set<string>;
};

/**
 * Below-xl persistent figure drawer: an always-mounted fixed bar so focus
 * changes never reflow the reading column. Shows the figure(s) cited by the
 * focused paragraph, or a browse entry when none is.
 *
 * When a paragraph is in focus, the strip shows only the referenced
 * figures/tables — a "Show all n" toggle switches to browsing everything.
 * The current figure is scrolled into view on paragraph change, cycling,
 * or open — instantly, and never in response to the user scrolling.
 * The toggle state resets when the focused paragraph changes.
 *
 * Paragraphs referencing multiple figures get a carousel (‹ i/n ›) in the
 * bar to cycle just the referenced ones, mirroring the desktop sidebar.
 */
export default function FigureSlot({ data, activeParaId, activeFigureIds }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [index, setIndex] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const rafRef = useRef(0);

  // Paragraph-scoped carousel (like the desktop sidebar): resets to the
  // first referenced figure when the focused paragraph changes.
  const [carousel, setCarousel] = useState<{ paraId: string | null; index: number }>({
    paraId: activeParaId,
    index: 0,
  });

  // "Show all" override, scoped to this paragraph: changing focus reverts to
  // the filtered view automatically.
  const [showAllFor, setShowAllFor] = useState<string | null>(null);

  const focused = [...activeFigureIds]
    .map((id) => data.figures.find((f) => f.id === id))
    .filter((f): f is Figure => !!f);
  const total = focused.length;
  const carouselIndex = carousel.paraId === activeParaId ? carousel.index : 0;
  const clamped = total > 0 ? Math.min(carouselIndex, total - 1) : 0;
  const current = total > 0 ? focused[clamped] : null;
  const setCarouselIndex = (next: number) =>
    setCarousel({ paraId: activeParaId, index: Math.max(0, Math.min(total - 1, next)) });

  const showAll = !!current && showAllFor === activeParaId;
  const visible = showAll || !current ? data.figures : focused;

  // Measure which card is snapped in view, for the "n / total" counter.
  // When the strip shows only the referenced cards, swiping it also drives
  // the carousel, so the bar and arrows stay in sync with the swipe.
  const filtered = !!current && !showAll;
  const measure = useCallback(() => {
    const strip = sheetRef.current;
    const first = strip?.firstElementChild as HTMLElement | null;
    if (!strip || !first) return;
    const gap = parseFloat(getComputedStyle(strip).columnGap || "0");
    const step = first.offsetWidth + gap;
    if (step <= 0) return;
    const i = Math.round(strip.scrollLeft / step);
    setIndex(i);
    if (filtered) {
      const clampedI = Math.max(0, Math.min(focused.length - 1, i));
      setCarousel((c) =>
        c.paraId === activeParaId && c.index === clampedI
          ? c
          : { paraId: activeParaId, index: clampedI },
      );
    }
  }, [filtered, focused.length, activeParaId]);

  // Position the strip on the focused figure. Called on paragraph change
  // and when the drawer is opened — deliberately not on strip scroll.
  const scrollToFocused = useCallback(() => {
    const strip = sheetRef.current;
    if (!strip || !current) return;
    const el = strip.querySelector<HTMLElement>(`#fig-${CSS.escape(current.id)}`);
    if (!el) return;
    strip.scrollTo({
      left: el.getBoundingClientRect().left - strip.getBoundingClientRect().left
        + strip.scrollLeft - (strip.clientWidth - el.clientWidth) / 2,
      // Instant jump — smooth scrolling flies past every figure in between.
      behavior: "auto",
    });
  }, [current]);

  const onScroll = () => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      measure();
    });
  };

  useEffect(() => {
    if (!expanded) return;
    scrollToFocused();
    // The strip's cards change on toggle and it remounts on every open, so
    // sample the position once after mount/toggle.
    const raf = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(raf);
  }, [activeParaId, expanded, showAll, scrollToFocused, measure]);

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

  if (data.figures.length === 0) return null;

  const label = current
    ? `${current.label}${total > 1 ? ` · ${clamped + 1}/${total}` : ""}`
    : `Figures & tables (${data.figures.length})`;
  const summary = current
    ? current.caption || "Figure cited by this paragraph"
    : "Browse all figures and tables";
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
              {current && !showAll ? "Cited by this paragraph" : "All figures & tables"}
            </span>
            <div className="flex shrink-0 items-center gap-3">
              <span
                className="font-sans text-xs font-medium tabular-nums text-subtle"
                aria-hidden="true"
              >
                {current && !showAll
                  ? `${clamped + 1} / ${total}`
                  : `${index + 1} / ${data.figures.length}`}
              </span>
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
          {/* Height is capped below the sticky header so the sheet never
              slides over the toolbar. Cards scroll internally (vertically)
              and align to the top so neighbours are never cut off by flex
              stretch. */}
          <div
            ref={sheetRef}
            onScroll={onScroll}
            className="flex max-h-[calc(100dvh-var(--header-height)-8.5rem-env(safe-area-inset-bottom))] snap-x snap-mandatory items-start justify-center-safe gap-3 overflow-x-auto overscroll-x-contain px-[7vw] pb-3 pt-2"
          >
            {visible.map((f) => (
              <div
                key={f.id}
                className="w-[86vw] max-w-[430px] shrink-0 snap-center"
              >
                {/* Inner vertical scroll: the strip itself is horizontal-only,
                    so each card owns its own scroll for tall content. */}
                <div className="max-h-[calc(100dvh-var(--header-height)-10.5rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain">
                  <FigureCard
                    figure={f}
                    arxivId={data.sourceId}
                    explanationSource={data.explanationSource}
                    active={activeFigureIds.has(f.id)}
                    compact
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex h-14 items-stretch">
        {total > 1 && (
          <button
            type="button"
            onClick={() => setCarouselIndex(clamped - 1)}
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
          <span className="max-w-[48%] shrink-0 truncate font-sans text-xs font-semibold text-accent">
            {label}
          </span>
          <span className="min-w-0 flex-1 truncate font-sans text-[13px] text-muted">
            {summary}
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
            onClick={() => setCarouselIndex(clamped + 1)}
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
