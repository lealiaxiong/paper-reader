"use client";

import { useId, useState } from "react";
import type { Figure } from "@/lib/types";
import type { FigureCitation } from "@/lib/figure-citations";
import FigureCrop from "./FigureCrop";
import FigureLightbox from "./FigureLightbox";
import FigureExplanation from "./FigureExplanation";

function citationContext(sectionTitle: string | null): string {
  const title = sectionTitle?.trim();
  if (!title) return "Cited in the text";
  if (title.startsWith("§")) return `Cited in ${title}`;
  const numbered = /^(\d+(?:\.\d+)*)\s+(.+)$/.exec(title);
  if (numbered) return `Cited in §${numbered[1]} ${numbered[2]}`;
  return `Cited in “${title}”`;
}

type Props = {
  figure: Figure;
  /** Source paper id, used to stream the PDF for BYOM crops. */
  arxivId: string;
  /** True when this figure is linked from the currently visible paragraph */
  active: boolean;
  /**
   * Compact media height budget for the mobile drawer. Captions are never
   * clamped — the drawer scrolls, so the full caption stays readable.
   */
  compact?: boolean;
  /** Who wrote the figure explanations, for attribution. */
  explanationSource?: "muse-ember" | "byom";
  /** Paragraphs citing this figure, in reading order. */
  citations?: FigureCitation[];
  /** Currently focused paragraph, to mark the matching citation row. */
  activeParaId?: string | null;
  /** Jump from a citation row to the citing paragraph. */
  onJumpToParagraph?: (paraId: string) => void;
  /** Carousel position info — only set on the carousel's active card */
  carousel?: {
    index: number;
    total: number;
    onPrev: () => void;
    onNext: () => void;
  };
};

export default function FigureCard({ figure, active, arxivId, explanationSource, citations, activeParaId, onJumpToParagraph, carousel, compact }: Props) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [citationsOpen, setCitationsOpen] = useState(false);
  const citationListId = useId();
  const panelUrls = figure.imageUrls ?? (figure.imageUrl ? [figure.imageUrl] : []);
  // Stacked multi-row figures (LaTeXML .ltx_flex_break) render as stacked
  // rows; everything else is one row. Invalid rows fall back to one row.
  const validRows =
    figure.panelRows &&
    figure.panelRows.length > 0 &&
    figure.panelRows.every(
      (row) =>
        Array.isArray(row) &&
        row.length > 0 &&
        row.every((idx) => Number.isInteger(idx) && idx >= 0 && idx < panelUrls.length),
    )
      ? figure.panelRows
      : panelUrls.length > 0
        ? [panelUrls.map((_, idx) => idx)]
        : [];
  const clickable = panelUrls.length > 0 || !!figure.tableHtml || !!figure.pdfPage;

  const body = panelUrls.length > 0 ? (
    // Use <img> for both PNG and SVG — <object> swallows click events so it
    // breaks the lightbox. Browsers render SVG in <img> fine. Multi-panel
    // figures (e.g. Attention Figure 2) render every panel, not just the first.
    panelUrls.length === 1 ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={panelUrls[0]}
        alt={figure.caption || figure.label}
        className={`w-full object-contain dark:brightness-[0.94] ${compact ? "max-h-44" : "max-h-72"} ${clickable ? "pointer-events-none" : ""}`}
        loading="lazy"
      />
    ) : (
      <div className={`flex flex-col gap-2 ${clickable ? "pointer-events-none" : ""}`}>
        {validRows.map((row, rowIdx) => (
          <div key={rowIdx} className="flex gap-2" role="group" aria-label={`${figure.label} panels`}>
            {row.map((panelIdx) => {
              const url = panelUrls[panelIdx];
              return (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={`${url}-${panelIdx}`}
                  src={url}
                  alt={figure.caption || figure.label}
                  className={`min-w-0 flex-1 object-contain dark:brightness-[0.94] ${compact ? "max-h-44" : "max-h-72"}`}
                  loading="lazy"
                />
              );
            })}
          </div>
        ))}
      </div>
    )
  ) : figure.tableHtml ? (
    <div className={`${compact ? "max-h-44" : "max-h-72"} overflow-auto font-reading text-[13px] leading-5 text-media-foreground [&_table]:border-collapse [&_th]:border-b [&_th]:border-media-border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:align-top [&_th]:font-semibold [&_td]:border-b [&_td]:border-media-border/70 [&_td]:px-2 [&_td]:py-1 [&_td]:align-top [&_td]:break-words [&_td]:tabular-nums [&_tr:nth-child(even)]:bg-black/[0.035]`}>
      <div dangerouslySetInnerHTML={{ __html: figure.tableHtml }} />
    </div>
  ) : figure.pdfPage ? (
    <FigureCrop
      arxivId={arxivId}
      pdfPage={figure.pdfPage}
      bbox={figure.bbox}
      label={figure.caption || figure.label}
    />
  ) : (
    <div className="flex h-24 items-center justify-center rounded bg-media font-sans text-xs text-media-foreground/70">
      No image available
    </div>
  );

  const openLightbox = () => setLightboxOpen(true);

  return (
    <>
      <figure
        id={`fig-${figure.id}`}
        className={`rounded-xl border bg-surface-raised p-3 transition-colors ${
          active
            ? "border-accent-border ring-1 ring-accent-border/30"
            : "border-border"
        }`}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <figcaption
            className={`font-sans text-xs font-semibold ${
              active ? "text-accent-strong" : "text-muted"
            }`}
          >
            {figure.label}
          </figcaption>
          {clickable && (
            <span
              className="font-sans text-xs text-subtle"
              title="Click to expand"
              aria-hidden="true"
            >
              ⤢
            </span>
          )}
        </div>
        {clickable ? (
          <div
            onClick={openLightbox}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openLightbox();
              }
            }}
            className="cursor-zoom-in rounded-lg border border-media-border bg-media p-2 transition-opacity hover:opacity-95"
            aria-label={`Expand ${figure.label}`}
          >
            {body}
          </div>
        ) : (
          <div className="rounded-lg border border-media-border bg-media p-2">
            {body}
          </div>
        )}
        {figure.caption && (
          <p className="mt-2.5 font-reading text-[13px] leading-[1.55] text-muted">
            {figure.caption}
          </p>
        )}
        {carousel && carousel.total > 1 && (
          <div className="mt-2.5 flex items-center justify-center gap-3 border-t border-border pt-2.5">
            <button
              onClick={carousel.onPrev}
              className="grid h-8 w-8 place-items-center rounded-md border border-border font-sans text-base text-accent transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-40"
              disabled={carousel.index === 0}
              aria-label="Previous figure"
            >
              ‹
            </button>
            <span className="font-sans text-xs font-medium tabular-nums text-subtle">
              {carousel.index + 1} / {carousel.total}
            </span>
            <span className="flex gap-1" aria-hidden="true">
              {Array.from({ length: carousel.total }).map((_, i) => (
                <span
                  key={i}
                  className={`h-1.5 w-1.5 rounded-full ${
                    i === carousel.index ? "bg-accent" : "bg-border-strong"
                  }`}
                />
              ))}
            </span>
            <button
              onClick={carousel.onNext}
              className="grid h-8 w-8 place-items-center rounded-md border border-border font-sans text-base text-accent transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-40"
              disabled={carousel.index === carousel.total - 1}
              aria-label="Next figure"
            >
              ›
            </button>
          </div>
        )}
        {figure.explanation && (
          <FigureExplanation
            explanation={figure.explanation}
            className="mt-2.5"
          />
        )}
        {citations && onJumpToParagraph && (
          citations.length === 0 ? (
            <p className="mt-2 font-sans text-xs leading-tight text-subtle">
              Not cited in the text
            </p>
          ) : (
            <div className="mt-2.5 border-t border-border pt-2.5">
              {citations.length === 1 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-sans text-xs leading-tight text-subtle">
                    {citationContext(citations[0].sectionTitle)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onJumpToParagraph(citations[0].paraId)}
                    className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-accent-border bg-accent-soft font-sans text-[11px] font-medium text-accent-strong transition-colors hover:bg-accent-soft-strong ${
                      compact ? "min-h-9 px-3 py-1.5" : "px-2 py-1"
                    }`}
                  >
                    Go to text
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setCitationsOpen((open) => !open)}
                    aria-expanded={citationsOpen}
                    aria-controls={citationListId}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-1 text-left font-sans text-xs font-medium text-accent transition-colors hover:bg-surface hover:text-accent-strong ${
                      compact ? "min-h-9 py-1.5" : "py-0.5"
                    }`}
                  >
                    <span>Cited in text ({citations.length})</span>
                    <span aria-hidden="true" className="text-xs leading-none">
                      {citationsOpen ? "▾" : "▸"}
                    </span>
                  </button>
                  {citationsOpen && (
                    <ol id={citationListId} className="mt-1.5 space-y-1.5">
                      {citations.map((citation) => {
                        const here = citation.paraId === activeParaId;
                        return (
                          <li key={citation.paraId}>
                            <button
                              type="button"
                              onClick={() => onJumpToParagraph(citation.paraId)}
                              aria-current={here ? "true" : undefined}
                              className={`group block w-full cursor-pointer rounded-md border px-2 py-1.5 text-left transition-colors ${
                                here
                                  ? "border-accent-border bg-accent-soft"
                                  : "border-border/80 bg-surface/60 hover:border-accent-border/70 hover:bg-surface active:bg-surface"
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                <span
                                  className={`min-w-0 truncate font-sans text-xs font-semibold leading-tight ${
                                    here ? "text-accent-strong" : "text-muted"
                                  }`}
                                >
                                  {citation.sectionTitle ?? "Cited in the text"}
                                </span>
                                {here ? (
                                  <span className="ml-auto shrink-0 rounded-full bg-accent px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wide text-button-foreground">
                                    here
                                  </span>
                                ) : (
                                  <span
                                    aria-hidden="true"
                                    className="ml-auto shrink-0 font-sans text-sm leading-none text-subtle transition-colors group-hover:text-accent"
                                  >
                                    ›
                                  </span>
                                )}
                              </span>
                              <span
                                className={`mt-0.5 line-clamp-2 font-reading text-[13px] leading-[1.5] ${
                                  here ? "text-foreground" : "text-muted"
                                }`}
                              >
                                {citation.snippet}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </>
              )}
            </div>
          )
        )}
      </figure>
      {lightboxOpen && (
        <FigureLightbox
          figure={figure}
          arxivId={arxivId}
          explanationSource={explanationSource}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
}
