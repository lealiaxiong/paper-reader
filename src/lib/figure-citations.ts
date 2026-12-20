import type { Figure, ReaderPayload, Section } from "./types";

/** One paragraph that references a figure. */
export interface FigureCitation {
  paraId: string;
  /** Zero-based position of the paragraph in reading order. */
  paraIndex: number;
  /** Section containing the paragraph, when the payload has sections. */
  sectionId: string | null;
  sectionTitle: string | null;
  sectionLevel: number | null;
  /** Short plain-text excerpt around the mention, with ellipses. */
  snippet: string;
}

/** figureId -> citing paragraphs in reading order. Figures with no cites are absent. */
export type CitationsByFigure = Record<string, FigureCitation[]>;

type CitationData = Pick<
  ReaderPayload,
  "paragraphs" | "figures" | "paraFigureMap" | "sections"
>;

const ANY_MENTION = /(?:Figures?|Figs?\.?|Tables?)\s*\d+/i;

// Block boundaries become a space so adjacent blocks do not run together;
// inline tags (spans, links, emphasis) are removed without adding spaces, so
// "Table <span>2</span>)" reads as "Table 2)".
const BLOCK_TAG =
  /<\/?(?:p|div|br|hr|li|ul|ol|tr|td|th|table|thead|tbody|tfoot|h[1-6]|blockquote|section|article|aside|figure|figcaption|header|footer|main|nav|pre)\b[^>]*>/gi;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * Flatten sanitized paragraph HTML to plain text for a citation snippet.
 * Math placeholders (`@@K{n}@@`) become a single ellipsis; block tags become
 * spaces and inline tags are dropped; the handful of entities sanitize-html
 * can emit are decoded.
 */
export function paragraphPlainText(html: string): string {
  return html
    .replace(/@@K\d+@@/g, "…")
    .replace(BLOCK_TAG, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = parseInt(entity.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      if (entity.startsWith("#")) {
        const code = parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return ENTITIES[entity.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Pattern that matches this figure's own label, e.g. `Figure 2` or `Table 1`. */
function mentionPattern(figure: Figure): RegExp | null {
  if (figure.number == null) return null;
  const prefix = figure.kind === "table" ? "Tables?" : "(?:Figures?|Figs?\\.?)";
  return new RegExp(`${prefix}\\s*${figure.number}\\b`, "i");
}

/** Collapse duplicate ellipses (math + truncation) and stray spaces before punctuation. */
function tidySnippet(snippet: string): string {
  return snippet
    .replace(/\s*…(?:\s*…)+/g, "…")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

/** Slice a readable window around the first mention, snapping to word edges. */
function snippetAround(text: string, pattern: RegExp): string {
  const match = pattern.exec(text);
  if (!match) {
    const head =
      text.length > 160
        ? `${text.slice(0, 160).replace(/\s+\S*$/, "")}…`
        : text;
    return tidySnippet(head);
  }
  const start = Math.max(0, match.index - 60);
  const end = Math.min(
    text.length,
    match.index + match[0].length + 90,
  );
  let snippet = text.slice(start, end).trim();
  if (start > 0) {
    const space = snippet.indexOf(" ");
    if (space > 0 && space < 16) snippet = snippet.slice(space + 1);
    snippet = `…${snippet}`;
  }
  if (end < text.length) {
    const space = snippet.lastIndexOf(" ");
    if (space > snippet.length - 16) snippet = snippet.slice(0, space);
    snippet = `${snippet}…`;
  }
  return tidySnippet(snippet);
}

/**
 * Invert `paraFigureMap` (paragraph -> cited figures) into figure -> citing
 * paragraphs, in reading order, with each paragraph's section and a snippet
 * around the figure mention. Deterministic and client-safe: no offset data
 * from the pipeline is required.
 */
export function buildFigureCitations(data: CitationData): CitationsByFigure {
  const map = data.paraFigureMap ?? {};
  const figuresById = new Map(data.figures.map((f) => [f.id, f]));
  const paraIndexById = new Map(
    data.paragraphs.map((p, index) => [p.id, index]),
  );

  // A section starts at its first paragraph; walk paragraphs in order and keep
  // the most recent start. Legacy payloads without sections simply get nulls.
  const sectionAt = new Map<number, Section>();
  for (const section of data.sections ?? []) {
    const index = paraIndexById.get(section.paragraphId);
    if (index != null && !sectionAt.has(index)) {
      sectionAt.set(index, section);
    }
  }

  const citations: CitationsByFigure = {};
  let currentSection: Section | null = null;

  data.paragraphs.forEach((paragraph, index) => {
    const starting = sectionAt.get(index);
    if (starting) currentSection = starting;

    const figureIds = map[paragraph.id];
    if (!figureIds || figureIds.length === 0) return;

    let plain: string | null = null;
    const seen = new Set<string>();
    for (const figureId of figureIds) {
      if (seen.has(figureId)) continue;
      seen.add(figureId);
      const figure = figuresById.get(figureId);
      if (!figure) continue;

      plain ??= paragraphPlainText(paragraph.html);
      const pattern = mentionPattern(figure) ?? ANY_MENTION;
      (citations[figureId] ??= []).push({
        paraId: paragraph.id,
        paraIndex: index,
        sectionId: currentSection?.id ?? null,
        sectionTitle: currentSection?.title ?? null,
        sectionLevel: currentSection?.level ?? null,
        snippet: snippetAround(plain, pattern),
      });
    }
  });

  return citations;
}
