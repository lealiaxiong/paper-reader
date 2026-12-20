"use client";

import { useEffect, useRef, useState } from "react";
import type { FigureLanding, ReaderPayload } from "@/lib/types";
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
 * Desktop (xl+) margin figures: sticky 360px sidebar with its own scroll,
 * hidden below 1280px where FigureSlot provides figure access. List is in
 * natural order, and on window scroll the inner list is scrolled so the
 * active figure appears at the same viewport Y as the active paragraph.
 *
 * Multi-figure paragraphs get a carousel: the active slot shows one figure
 * at a time with prev/next nav and dots. When the paragraph changes, the
 * carousel resets to index 0. While scrolling within the same paragraph,
 * the chosen index is preserved (no auto-advance).
 */
export default function FigureSidebar({ data, activeParaId, activeFigureIds, citations, landing, onJumpToParagraph }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // Following pauses when the reader scrolls the figure list by hand, so the
  // text moving underneath does not yank their place. "Follow text" resumes.
  const [follow, setFollow] = useState(true);
  // Carousel state: index within the active paragraph's figure list, together
  // with the paragraph it belongs to and the text-jump it was chosen under.
  // Changing paragraphs (or receiving a new jump) derives the right index in
  // render — no effect/reset pass needed.
  const [carousel, setCarousel] = useState<{
    paraId: string | null;
    index: number;
    landing: FigureLanding | null;
  }>({ paraId: activeParaId, index: 0, landing: null });

  // Ordered list of figures cited by the active paragraph (in reading order,
  // as returned by the regex map). Empty when the paragraph cites nothing.
  const activeFigures = [...activeFigureIds]
    .map((id) => data.figures.find((f) => f.id === id))
    .filter((f): f is NonNullable<typeof f> => !!f);
  const carouselTotal = activeFigures.length;

  // A text jump names the figure that should be focused when the landing
  // paragraph cites several. It takes precedence until the reader picks a
  // figure for that paragraph under the same jump.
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
  const clampedIndex = carouselIndex >= carouselTotal ? carouselTotal - 1 : carouselIndex;
  const currentCarouselFigure = carouselTotal > 0 ? activeFigures[clampedIndex] : null;

  const setCarouselIndex = (next: number | ((index: number) => number)) => {
    setCarousel((c) => {
      const base = resolveCarouselIndex(c);
      return {
        paraId: activeParaId,
        index: typeof next === "function" ? next(base) : next,
        landing,
      };
    });
  };

  const onPrev = () => setCarouselIndex((i) => Math.max(0, i - 1));
  const onNext = () => setCarouselIndex((i) => Math.min(carouselTotal - 1, i + 1));

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const pause = () => setFollow(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "PageDown" ||
        e.key === "PageUp" ||
        e.key === "Home" ||
        e.key === "End" ||
        e.key === " "
      ) {
        setFollow(false);
      }
    };
    // Dragging the list's own scrollbar targets the container; clicks inside
    // cards (lightbox, citation toggle) should keep following the text.
    const onPointerDown = (e: PointerEvent) => {
      if (e.target === container) setFollow(false);
    };
    container.addEventListener("wheel", pause, { passive: true });
    container.addEventListener("touchmove", pause, { passive: true });
    container.addEventListener("keydown", onKeyDown);
    container.addEventListener("pointerdown", onPointerDown);
    return () => {
      container.removeEventListener("wheel", pause);
      container.removeEventListener("touchmove", pause);
      container.removeEventListener("keydown", onKeyDown);
      container.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  useEffect(() => {
    if (!follow) return;
    // Scroll-sync only makes sense in the desktop side-by-side layout;
    // below 1280px the sidebar is hidden and FigureSlot is used. Checked
    // on every tick so resizing across the breakpoint behaves too.
    const mq = window.matchMedia("(min-width: 1280px)");

    const sync = () => {
      if (!mq.matches) return;
      const container = scrollRef.current;
      if (!container) return;

      const activePara = document.querySelector<HTMLElement>(
        "[data-para-id][data-active='true']",
      );
      if (!activePara) return;

      // Align the currently shown carousel figure (or first active figure).
      const targetId = currentCarouselFigure?.id ?? [...activeFigureIds][0];
      if (!targetId) return;
      const figEl = document.getElementById(`fig-${targetId}`);
      if (!figEl) return;

      const paraTop = activePara.getBoundingClientRect().top;
      const figTop = figEl.getBoundingClientRect().top;
      container.scrollTop += figTop - paraTop;
      container.scrollTop = Math.max(
        0,
        Math.min(container.scrollTop, container.scrollHeight - container.clientHeight),
      );
    };

    let raf = 0;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      raf = requestAnimationFrame(() => {
        sync();
        ticking = false;
      });
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    sync();

    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [activeParaId, activeFigureIds, currentCarouselFigure, follow]);

  const hasExplanations = data.figures.some((figure) => !!figure.explanation);
  const hasAgentNotes =
    data.explanationSource === "byom" && hasExplanations;
  const noteAuthorLabel =
    data.explanationClient?.model ||
    data.explanationClient?.name ||
    "your model";

  if (data.figures.length === 0) {
    return (
      <aside className="hidden w-full xl:block">
        <p className="text-sm leading-relaxed text-subtle">
          No figures detected in this paper.
        </p>
      </aside>
    );
  }

  return (
    <aside className="hidden w-full xl:block">
      <div className="sticky top-[calc(var(--header-height)+1rem)] flex max-h-[calc(100dvh-var(--header-height)-2rem)] flex-col">
        <div className="pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-sans text-xs font-semibold text-muted">Figures</h2>
            {hasAgentNotes && (
              <Pill
                title={`“In short” figure notes provided by ${noteAuthorLabel}`}
              >
                Notes by {noteAuthorLabel}
              </Pill>
            )}
            {!follow && (
              <button
                type="button"
                onClick={() => setFollow(true)}
                title="Resume syncing the figure list with the text"
                className="ml-auto rounded-full border border-accent-border bg-accent-soft px-2 py-0.5 font-sans text-[11px] font-medium text-accent-strong transition-colors hover:bg-accent-soft-strong"
              >
                Follow text
              </button>
            )}
          </div>
          {hasExplanations && !hasAgentNotes && (
            <p className="mt-1 font-sans text-[11px] leading-tight text-subtle">
              {explanationNote(data.explanationSource)}
            </p>
          )}
        </div>
        <div
          ref={scrollRef}
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-4 pr-1"
        >
          {/* Natural order — no reordering. The scroll-sync above places the
              active figure next to its paragraph. The carousel figure carries
              the prev/next nav; other linked figures keep natural position. */}
          {data.figures.map((f) => (
            <FigureCard
              key={f.id}
              figure={f}
              arxivId={data.sourceId}
              explanationSource={data.explanationSource}
              active={activeFigureIds.has(f.id)}
              citations={citations[f.id] ?? []}
              activeParaId={activeParaId}
              onJumpToParagraph={(paraId) => {
                setFollow(true);
                onJumpToParagraph(paraId, f.id);
              }}
              carousel={
                currentCarouselFigure?.id === f.id && carouselTotal > 1
                  ? {
                      index: clampedIndex,
                      total: carouselTotal,
                      onPrev,
                      onNext,
                    }
                  : undefined
              }
            />
          ))}
        </div>
      </div>
    </aside>
  );
}
