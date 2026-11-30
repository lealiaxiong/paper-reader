/**
 * Deterministic paragraph → PDF page map (M5).
 *
 * The map is derived from text only — the model never supplies page numbers.
 * Each paragraph's opening words are searched, in reading order, against
 * per-page text extracted from the streamed PDF. Results are monotonic:
 * a paragraph never maps to an earlier page than the previous one.
 * Unmatched paragraphs inherit the previous page (page 1 for leading ones).
 * The mapping is approximate on multi-column papers (MVP: page granularity).
 */
export type PageMapPara = { id: string; text: string };

function normalize(value: string): string {
  return value
    .replace(/@@K\d+@@/g, " ")
    .replace(/<[^>]+>/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function needle(text: string, words: number): string {
  const parts = text.split(" ").filter(Boolean);
  return parts.slice(0, words).join(" ");
}

export function buildPageMap(
  paragraphs: PageMapPara[],
  pageTexts: string[],
): Record<string, number> {
  const pages = pageTexts.map(normalize);
  const map: Record<string, number> = {};
  let lastPage = 1;

  for (const para of paragraphs) {
    const text = normalize(para.text);
    if (!text || pages.length === 0) {
      map[para.id] = lastPage;
      continue;
    }

    let found: number | null = null;
    for (const words of [8, 6, 4]) {
      const n = needle(text, words);
      if (!n) continue;
      // Search from the current position onward; fall back to a full scan so
      // a missed needle doesn't strand every later paragraph.
      for (let i = lastPage - 1; i < pages.length; i++) {
        if (pages[i].includes(n)) {
          found = i + 1;
          break;
        }
      }
      if (found !== null) break;
      for (let i = 0; i < pages.length; i++) {
        if (pages[i].includes(n)) {
          // Only accept an earlier page if it is at least the last match:
          // keeps monotonicity while recovering from a missed needle.
          if (i + 1 >= lastPage) found = i + 1;
          break;
        }
      }
      if (found !== null) break;
    }

    if (found !== null) {
      lastPage = Math.max(lastPage, found);
      map[para.id] = lastPage;
    } else {
      map[para.id] = lastPage;
    }
  }

  return map;
}
