import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import sanitizeHtml from "sanitize-html";
import type {
  Figure,
  Paragraph,
  ReaderData,
  ReaderPayload,
  Section,
} from "@/lib/types";

const MAX_HTML_BYTES = 5 * 1024 * 1024;

const ARXIV_HTML_BASE = "https://arxiv.org/html/";
const ARXIV_ID_PATTERN = /^\d{4}\.\d{4,5}$/;
const LATEXML_PATTERN = /class="[^"]*\bltx_(?:document|page_main|para|p)\b/;

export type HtmlProviderId = "arxiv-html" | "ar5iv";

export interface FetchedPaperHtml {
  html: string;
  provider: HtmlProviderId;
  baseUrl: string;
}

type HtmlProvider = {
  id: HtmlProviderId;
  label: string;
  baseUrl: string;
  url: (arxivId: string) => string;
};

const HTML_PROVIDERS: readonly HtmlProvider[] = [
  {
    id: "arxiv-html",
    label: "arXiv",
    baseUrl: ARXIV_HTML_BASE,
    url: (arxivId) => `${ARXIV_HTML_BASE}${arxivId}`,
  },
  {
    id: "ar5iv",
    label: "ar5iv",
    baseUrl: "https://ar5iv.arxiv.org/html/",
    url: (arxivId) => `https://ar5iv.arxiv.org/html/${arxivId}`,
  },
];

class ProviderFetchError extends Error {
  constructor(
    message: string,
    readonly canFallback: boolean,
  ) {
    super(message);
  }
}

export class PaperHtmlUnavailableError extends Error {
  readonly code = "NO_HTML_AVAILABLE";
  readonly docUrl = "/docs/agent-assist";

  constructor(readonly arxivId: string) {
    super(`No HTML reader is available for arXiv:${arxivId}.`);
    this.name = "PaperHtmlUnavailableError";
  }
}

async function fetchFromProvider(
  provider: HtmlProvider,
  arxivId: string,
): Promise<FetchedPaperHtml> {
  let res: Response;
  try {
    res = await fetch(provider.url(arxivId), {
      headers: { "User-Agent": "paper-reader/0.1 (arXiv HTML reader)" },
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ProviderFetchError(`${provider.label} could not be reached`, true);
  }

  if (res.status === 404) {
    throw new ProviderFetchError(`${provider.label} has no HTML for this paper`, true);
  }
  if (!res.ok) {
    throw new ProviderFetchError(
      `${provider.label} returned ${res.status}`,
      res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500,
    );
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (contentType && !contentType.toLowerCase().includes("text/html")) {
    throw new ProviderFetchError(`${provider.label} did not return an HTML page`, true);
  }

  const declaredLength = Number(res.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_HTML_BYTES) {
    throw new ProviderFetchError(
      `The HTML for arXiv:${arxivId} is too large to process (over 5 MB).`,
      false,
    );
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch {
    throw new ProviderFetchError(`${provider.label} response could not be read`, true);
  }
  if (bytes.byteLength > MAX_HTML_BYTES) {
    throw new ProviderFetchError(
      `The HTML for arXiv:${arxivId} is too large to process (over 5 MB).`,
      false,
    );
  }

  const html = new TextDecoder().decode(bytes);
  if (!html.includes("<html")) {
    throw new ProviderFetchError(`${provider.label} returned an unexpected response`, true);
  }
  if (!LATEXML_PATTERN.test(html)) {
    throw new ProviderFetchError(`${provider.label} did not return paper content`, true);
  }

  return { html, provider: provider.id, baseUrl: provider.baseUrl };
}

/**
 * Fetch the paper's HTML, preferring arXiv and falling back to ar5iv when
 * arXiv has no HTML version. ar5iv can return a 200 redirect to the abstract
 * page when it has no conversion, so a successful status alone is not enough.
 */
export async function fetchPaperHtml(arxivId: string): Promise<FetchedPaperHtml> {
  if (!ARXIV_ID_PATTERN.test(arxivId)) {
    throw new Error(`Invalid arXiv ID: ${arxivId}`);
  }

  const failures: string[] = [];
  for (const provider of HTML_PROVIDERS) {
    try {
      return await fetchFromProvider(provider, arxivId);
    } catch (err) {
      if (!(err instanceof ProviderFetchError)) throw err;
      if (!err.canFallback) throw err;
      failures.push(err.message);
    }
  }

  throw new PaperHtmlUnavailableError(arxivId);
}

/**
 * Probe whether deterministic HTML exists without downloading the whole page.
 * A 200 from ar5iv can be an abstract page when there is no conversion, so the
 * first chunk must contain LaTeXML markup. Network failures count as "no HTML"
 * (the caller may still accept a BYOM payload).
 */
export async function probePaperHtml(arxivId: string): Promise<{
  available: boolean;
  provider?: HtmlProviderId;
}> {
  if (!ARXIV_ID_PATTERN.test(arxivId)) return { available: false };

  for (const provider of HTML_PROVIDERS) {
    let res: Response;
    try {
      res = await fetch(provider.url(arxivId), {
        headers: { "User-Agent": "paper-reader/0.1 (arXiv HTML reader)" },
        redirect: "follow",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      continue;
    }

    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const redirectedToAbstract =
      provider.id === "ar5iv" && /\/abs\//.test(res.url);

    if (
      !res.ok ||
      (contentType && !contentType.includes("text/html")) ||
      redirectedToAbstract
    ) {
      await res.body?.cancel();
      continue;
    }

    const reader = res.body?.getReader();
    if (!reader) continue;

    const decoder = new TextDecoder();
    let prefix = "";
    try {
      while (prefix.length < 64 * 1024) {
        const { done, value } = await reader.read();
        if (done) break;
        prefix += decoder.decode(value, { stream: true });
      }
    } catch {
      await reader.cancel();
      continue;
    }
    await reader.cancel();

    if (LATEXML_PATTERN.test(prefix)) {
      return { available: true, provider: provider.id };
    }
  }

  return { available: false };
}

/**
 * Allowlist for paragraph HTML. arXiv HTML is untrusted markup: it is generated
 * from author-controlled LaTeX, so anything that can execute script or leak
 * data must be stripped before it reaches dangerouslySetInnerHTML.
 * No styles, no ids, no event handlers, only http(s)/mailto links.
 */
export const PARAGRAPH_SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: ["a", "b", "i", "em", "strong", "cite", "sub", "sup", "code", "span", "br"],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    sup: ["class"],
  },
  allowedClasses: { sup: ["footnote-ref"] },
  allowedSchemes: ["http", "https", "mailto"],
  allowProtocolRelative: false,
};

/**
 * Allowlist for table markup (tables are rendered as raw HTML, unlike math).
 * Keeps the structural table tags, native MathML (arXiv tables can contain
 * formulas), and the inline styles LaTeXML uses for layout — widths, padding,
 * font sizes — with values constrained so no script/url() can sneak in.
 */
export const TABLE_SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: [
    "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col",
    "span", "a", "b", "i", "em", "strong", "cite", "sub", "sup", "code", "br",
    "math", "semantics", "annotation", "mrow", "mi", "mo", "mn", "ms", "mtext",
    "mspace", "msup", "msub", "msubsup", "mfrac", "msqrt", "mroot", "mtable",
    "mtr", "mtd", "munder", "mover", "munderover", "mphantom",
  ],
  allowedAttributes: {
    table: ["style"],
    thead: ["style"],
    tbody: ["style"],
    tfoot: ["style"],
    tr: ["style"],
    th: ["colspan", "rowspan", "scope", "style"],
    td: ["colspan", "rowspan", "style"],
    caption: [],
    colgroup: ["span"],
    col: ["span", "width"],
    span: ["style"],
    a: ["href", "title", "target", "rel"],
    math: ["xmlns", "display", "alttext", "displaystyle"],
    semantics: [],
    annotation: ["encoding"],
    mrow: [],
    mi: ["mathvariant"],
    mo: ["stretchy", "fence", "lspace", "rspace", "mathcolor", "mathsize"],
    mn: [],
    mtext: [],
    mspace: ["width", "height", "depth"],
    msup: [],
    msub: [],
    msubsup: [],
    mfrac: ["linethickness"],
    msqrt: [],
    mroot: [],
    mtable: ["columnalign", "rowspacing", "columnspacing"],
    mtr: [],
    mtd: ["columnalign", "columnspan", "rowspan"],
    munder: [],
    mover: [],
    munderover: [],
    mphantom: [],
  },
  allowedStyles: {
    "*": {
      "font-size": [/^\d+(\.\d+)?(pt|px|em|rem|%)$/],
      "font-weight": [/^(normal|bold|[1-9]00)$/],
      "font-style": [/^(normal|italic)$/],
      "text-align": [/^(left|right|center|justify)$/],
      "vertical-align": [/^(top|middle|bottom|baseline)$/],
      "list-style-type": [/^none$/],
      width: [/^\d+(\.\d+)?(pt|px|em|rem|%)$/],
      padding: [/^\d+(\.\d+)?(pt|px|em|rem|%)(\s+\d+(\.\d+)?(pt|px|em|rem|%)){0,3}$/],
      "padding-left": [/^\d+(\.\d+)?(pt|px|em|rem|%)$/],
      "padding-right": [/^\d+(\.\d+)?(pt|px|em|rem|%)$/],
      "padding-top": [/^\d+(\.\d+)?(pt|px|em|rem|%)$/],
      "padding-bottom": [/^\d+(\.\d+)?(pt|px|em|rem|%)$/],
    },
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowProtocolRelative: false,
};

/** Resolve a src/data attribute against the provider that served the page. */
function resolveImageUrl(raw: string | undefined, baseUrl: string): string | null {
  if (!raw) return null;
  if (raw.startsWith("data:")) return raw;
  try {
    const url = new URL(raw, baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Extract a paragraph's display HTML: replace <math> with @@K{n}@@
 * placeholders (TeX stored in mathTex), strip inline footnote content
 * (keeping only a small superscript marker), resolve citation links
 * (#bib.*) to external sources, keep <a> links, strip other inline tags.
 * The frontend renders KaTeX for @@K{n}@@ segments.
 */
function extractParagraphHtml(
  $: CheerioAPI,
  el: unknown,
  // bibId -> { url: external URL | full entry text } for citation resolution
  bibExternal: Map<string, { url: string | null; entry: string }>,
): { html: string; mathTex: string[] } {
  const mathTex: string[] = [];
  const $el = $(el as never).clone();

  // Strip inline footnote content, keeping only the superscript marker.
  // arXiv HTML embeds the full footnote text inside body paragraphs —
  // we remove that duplicated text and leave a clean sup marker.
  $el.find(".ltx_note").each((_i: number, nEl: unknown) => {
    const num = $(nEl as never).find(".ltx_note_mark").first().text().trim() || "";
    // Build a DOM node instead of interpolating into an HTML string: the mark
    // text is author-controlled and must never be re-parsed as markup.
    $(nEl as never).replaceWith($("<sup>").addClass("footnote-ref").text(num));
  });

  $el.find("math").each((_i: number, mathEl: unknown) => {
    const $math = $(mathEl as never);
    const tex =
      $math.find('annotation[encoding="application/x-tex"]').first().text().trim() ||
      $math.attr("alttext") ||
      "";
    const idx = mathTex.length;
    mathTex.push(tex);
    $(mathEl as never).replaceWith(`@@K${idx}@@`);
  });

  $el.find("a").each((_i: number, aEl: unknown) => {
    const href = $(aEl as never).attr("href") || "";
    // Citation links (#bib.*): rewrite to the external source (arXiv/DOI).
    // Goal: reader never has to jump to a bibliography at the end.
    if (href.startsWith("#bib.")) {
      const bibId = href.slice(1); // e.g. "bib.bib18"
      const info = bibExternal.get(bibId);
      if (info?.url) {
        // Resolved citation → external source (new tab, no page jump)
        $(aEl as never).attr("href", info.url);
        $(aEl as never).attr("target", "_blank");
        $(aEl as never).attr("rel", "noopener noreferrer");
        $(aEl as never).attr("title", info.entry);
      } else if (info?.entry) {
        // No external URL: link to Google Scholar search for this source,
        // with the full bibliography entry as a tooltip.
        // Scholar ranks best with a *short* query (first author + title).
        // The entry text is "Author et al., (Year) Full Authors... Title. Venue."
        // We extract a compact query: first author(s) + first N chars + year.
        const scholarQuery = scholarQueryFromEntry(info.entry);
        const scholar = `https://scholar.google.com/scholar?q=${encodeURIComponent(scholarQuery)}`;
        $(aEl as never).attr("href", scholar);
        $(aEl as never).attr("target", "_blank");
        $(aEl as never).attr("rel", "noopener noreferrer");
        $(aEl as never).attr("title", info.entry);
      } else {
        // No bib info at all — keep the citation text as plain text.
        $(aEl as never).replaceWith($("<span>").text(normalizeCitation($(aEl as never).text())));
      }
      // Normalize double commas: "Bender et al.,, 2021" → "Bender et al., 2021"
      const rawText = $(aEl as never).text();
      $(aEl as never).text(normalizeCitation(rawText));
    } else if (href.startsWith("http") || href.startsWith("/") || href.startsWith("arxiv.org")) {
      // Absolute links: arxiv.org/html/... should open arXiv directly
      if (href.startsWith("arxiv.org/")) {
        $(aEl as never).attr("href", `https://${href}`);
      }
      $(aEl as never).attr("target", "_blank");
      $(aEl as never).attr("rel", "noopener noreferrer");
    } else if (href.startsWith("#")) {
      // Other internal anchors (figures/sections): remove link, keep text.
      $(aEl as never).replaceWith($("<span>").text($(aEl as never).text()));
    }
  });

  let html = $el.html() as string;
  // Final gate: allowlist-sanitize everything that will be injected as raw HTML.
  html = sanitizeHtml(html, PARAGRAPH_SANITIZE);
  html = html.replace(/\s+/g, " ").trim();
  return { html, mathTex };
}
/** Fix common citation punctuation artifacts: double commas, stray spaces. */
function normalizeCitation(text: string): string {
  return text
    .replace(/,\s*,/g, ",")            // ",, " → ", "
    .replace(/\s+([,.;:])/g, "$1")    // remove space before punctuation
    .replace(/([,.;:])\s*([,.;:])/g, "$1 ") // dedupe punctuation clusters
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Build a short Google Scholar query from a full bibliography entry.
 * Entry format: "Author et al., (Year) Full Authors. Title. Venue."
 * Scholar ranks best on "first-author title year" — long author lists
 * dilute the signal and push the desired paper down the results.
 * e.g. "Bender et al., (2021) Bender, E. M., ... On the dangers of stochastic
 * parrots..." → "Bender et al. On the dangers of stochastic parrots 2021"
 */
export function scholarQueryFromEntry(entry: string): string {
  // Split off the "Author et al., (Year)" header in one go. `[^(]*?` is lazy
  // so it stops at the first "(YYYY" — handles multi-author forms like
  // "Rudinger et al., (2018) Rudinger, R., ..." correctly.
  const m = entry.match(/^([^(]*?)\((\d{4})[a-z]?\)\s*(.*)$/);
  if (!m) return entry.slice(0, 120).trim();
  const [, header, year, rest] = m;
  // strip "et al.," suffix then take the LAST surname token
  // ("Bender et al.," → "Bender"; "Y. Li, Y. Ma, ..." → header keeps first few)
  const firstSurname =
    header
      .replace(/\s+et al\.?\s*,?\s*$/i, "")
      .replace(/,\s*$/, "")
      .split(/\s+/)
      .pop()
      ?.replace(/[^A-Za-zÀ-ÿ]/g, "") || header.trim();
  // `rest` is "Rudinger, R., Naradowsky, J., ... (2018). Title. Venue." —
  // the author list itself ends with "(YYYY)." then the title begins.
  // Find that boundary directly: title starts after the first "(YYYY)."
  const titleStart = rest.search(/\(\d{4}\)\.\s+/);
  let titleSegment: string;
  if (titleStart !== -1) {
    titleSegment = rest.slice(titleStart).replace(/^\(\d{4}\)\.\s+/, "").split(/\.\s+/)[0] ?? "";
  } else {
    // Fallback: first segment that isn't an author-list fragment.
    const segments = rest.split(/\.\s+/);
    titleSegment =
      segments.find((s) => !/^[A-ZÀ-Ÿ][a-zà-ÿ-]+,\s*[A-Z]\./.test(s.trim()) && s.trim().length > 5) ||
      segments[0] ||
      "";
  }
  const shortTitle = titleSegment.split(/\s+/).slice(0, 8).join(" ");
  return `${firstSurname} ${shortTitle} ${year}`.replace(/\s+/g, " ").trim();
}

/**
 * Resolve a bibliography entry to an external URL using the same preference
 * as the deterministic reader: explicit URL, then arXiv ID/DOI in the text,
 * then a Google Scholar search. Returns null when nothing safe can be formed.
 */
export function resolveBibliographyUrl(
  text: string,
  providedUrl?: string,
): string | null {
  if (providedUrl) {
    try {
      const url = new URL(providedUrl);
      if (url.protocol === "http:" || url.protocol === "https:") return url.href;
    } catch {
      // Fall through to text-based resolution.
    }
  }
  const arxivMatch = text.match(/arXiv:(\d{4}\.\d{4,5})/i);
  if (arxivMatch) return `https://arxiv.org/abs/${arxivMatch[1]}`;
  const doiMatch = text.match(/DOI:\s*([^\s,;]+)/i) || text.match(/10\.\d{4,}\/[^\s,;]+/i);
  if (doiMatch) {
    const doi = (doiMatch[1] || doiMatch[0]).replace(/^DOI:\s*/i, "");
    if (doi) return `https://doi.org/${doi}`;
  }
  const query = scholarQueryFromEntry(text);
  return query ? `https://scholar.google.com/scholar?q=${encodeURIComponent(query)}` : null;
}

function normalizeTitle(rawTitle: string, arxivId: string): string {
  const title = rawTitle
    .replace(/^\[\s*(?:arXiv:)?\d{4}\.\d{4,5}(?:v\d+)?\s*\]\s*/i, "")
    .replace(/\s*[-–—]\s*(?:arXiv|ar5iv).*$/i, "")
    .trim();
  return title || `arXiv:${arxivId}`;
}

export function extractPaper(
  html: string,
  arxivId: string,
  baseUrl = ARXIV_HTML_BASE,
): ReaderData {
  const $ = cheerio.load(html);

  const title = normalizeTitle($("title").text().trim(), arxivId);

  // --- Authors: .ltx_personname elements in the title block ---
  // Footnote/affiliation notes (e.g. "11footnotemark: 1") are nested inside
  // author names; remove them before reading the text.
  const authors: string[] = [];
  $(".ltx_personname").each((_i: number, el: unknown) => {
    const $name = $(el as never).clone();
    $name.find(".ltx_note").remove();
    const name = $name
      .text()
      .replace(/\s+/g, " ")
      .replace(/[*†]+\s*$/, "") // strip footnote marks (e.g. "Jeff Wu*")
      .trim();
    if (name) authors.push(name);
  });
  // Fallback: concatenated .ltx_authors block (strip thanks notes)
  if (authors.length === 0) {
    const $block = $(".ltx_authors").first().clone();
    $block.find(".ltx_note").remove();
    const block = $block
      .text()
      .replace(/\s+/g, " ")
      .replace(/thanks:.*?(\.\s|$)/gi, "")
      .trim();
    if (block) authors.push(block.replace(/^\S+\s*—?\s*/, ""));
  }

  // --- Build bibId -> { url, entry } map from the bibliography ---
  // arXiv HTML renders bibliography entries as plain text — arXiv IDs and
  // DOIs appear as *text* (e.g. "arXiv:2012.05672"), not as <a> links.
  // The source page itself has no working external links for citations.
  // Priority: if the source HTML *does* contain a link (some papers do),
  // use it directly. Otherwise resolve from the text: arXiv ID → arxiv.org,
  // DOI → doi.org. Scholar fallback only when neither is present.
  const bibExternal = new Map<string, { url: string | null; entry: string }>();
  $(".ltx_bibliography li").each((_i: number, el: unknown) => {
    const id = $(el as never).attr("id");
    if (!id) return;
    const entry = $(el as never).text().replace(/\s+/g, " ").trim();
    // 1) Direct <a> link in the source (if the paper's HTML has one)
    const directHref = $(el as never).find("a[href^='http']").first().attr("href");
    let url: string | null = directHref ?? null;
    // 2) Text-based resolution: arXiv ID or DOI appearing in the entry
    if (!url) {
      const arxivMatch = entry.match(/arXiv:(\d{4}\.\d{4,5})/i);
      const doiMatch = entry.match(/DOI:\s*([^\s,;]+)/i) || entry.match(/10\.\d{4,}\/[^\s,;]+/i);
      if (arxivMatch) {
        url = `https://arxiv.org/abs/${arxivMatch[1]}`;
      } else if (doiMatch) {
        const doi = doiMatch[1] || doiMatch[0];
        url = `https://doi.org/${doi.replace(/^DOI:\s*/i, "")}`;
      }
    }
    bibExternal.set(id, { url, entry });
  });

  // --- Paragraphs + sections: body <p>, excluding chrome (dialogs, nav,
  // bibliography, sidebars, header/footer). Walk headings and paragraphs in
  // document order so each LaTeXML heading anchors to the first paragraph
  // that follows it (the TOC target). Headings with no following body
  // paragraph (e.g. References, whose entries are <li> not <p>) are dropped.
  const ancestorChrome =
    "dialog, figure, table, .ltx_sidebar, header, footer, nav, .ltx_bibliography, [id*='modal']";
  const paragraphs: Paragraph[] = [];
  const sections: Section[] = [];
  let pendingSection: { title: string; level: number } | null = null;
  $(
    "h2.ltx_title_section, h3.ltx_title_subsection, h4.ltx_title_subsubsection, p",
  ).each((_i: number, el: unknown) => {
    const $el = $(el as never);
    if ($el.is("h2, h3, h4")) {
      const title = $el.text().trim().replace(/\s+/g, " ");
      if (title) {
        const level = $el.hasClass("ltx_title_section")
          ? 1
          : $el.hasClass("ltx_title_subsection")
            ? 2
            : 3;
        pendingSection = { title, level };
      }
      return;
    }
    if ($el.closest(ancestorChrome).length) return;
    const text = $el.text().trim().replace(/\s+/g, " ");
    if (text.length < 10) return; // skip nav remnants / labels
    const { html, mathTex } = extractParagraphHtml($, el, bibExternal);
    // text is the plain version; html has @@K@@ placeholders + links
    const id = `p${paragraphs.length + 1}`;
    paragraphs.push({ id, text, html, mathTex });
    if (pendingSection) {
      sections.push({
        id: `s${sections.length + 1}`,
        title: pendingSection.title,
        level: pendingSection.level,
        paragraphId: id,
      });
      pendingSection = null;
    }
  });

  // --- Figures: caption + image (img src or object data for SVG) or table HTML ---
  // arXiv HTML sometimes splits one logical figure/table across multiple
  // <figure> elements (panels share an id prefix like S3.T2.fig1.S...).
  // We merge panels that share the same label AND number into one Figure,
  // preferring the panel with an image; tableHtml is only kept when no
  // image exists.
  const merged = new Map<
    string,
    { caption: string; label: string; number: number | null; kind: "figure" | "table"; imageUrls: string[]; panelRows: number[][]; tableHtml: string | null }
  >();

  $("figure").each((_i: number, el: unknown) => {
    const $f = $(el as never);
    const caption = $f
      .find("figcaption")
      .first()
      .text()
      .trim()
      .replace(/\s+/g, " ");
    if (!caption) return;

    const numMatch = caption.match(/^(Figure|Fig\.?|Table)\s*(\d+)/i);
    const kind = numMatch && numMatch[1].toLowerCase().startsWith("table") ? "table" : "figure";
    const labelMatch = caption.match(/^((?:Figure|Table|Fig\.?)\s*\d+)/i);
    const number = numMatch ? parseInt(numMatch[2], 10) : null;
    const rawId = $f.attr("id") || "";
    const panelKey = rawId.replace(/\.sf\d+$/, "").replace(/\.fig\d+$/, "");
    const label = labelMatch ? labelMatch[1] : panelKey || `Figure ${merged.size + 1}`;

    // LaTeXML emits one logical figure as several panels: either several
    // <img>/<object> children inside a single <figure> (Attention Figure 2:
    // left + right halves), or several <figure> elements merged by the key
    // below. Collect every panel image in document order; callers keep all.
    //
    // Layout is deterministic: panels flow in one row unless a
    // `.ltx_flex_break` div forces a new row (Attention Figure 4/5 stack
    // top/bottom with a break between full-width cells). Record the row
    // grouping alongside the images.
    const rawImageUrls: string[] = [];
    const panelRows: number[][] = [];
    let currentRow: number[] = [];
    $f.find("img[src], object[data], .ltx_flex_break").each((_j: number, media: unknown) => {
      const $media = $(media as never);
      if ($media.hasClass("ltx_flex_break")) {
        if (currentRow.length > 0) panelRows.push(currentRow);
        currentRow = [];
        return;
      }
      const resolved = resolveImageUrl(
        $media.attr("data") ?? $media.attr("src"),
        baseUrl,
      );
      if (resolved && !rawImageUrls.includes(resolved)) {
        currentRow.push(rawImageUrls.push(resolved) - 1);
      }
    });
    if (currentRow.length > 0) panelRows.push(currentRow);

    const $table = $f.find("table").first();
    let tableHtml: string | null = null;
    if (rawImageUrls.length === 0 && $table.length) {
      // Ship lean markup: our viewer styles tables with CSS, so LaTeXML's
      // class/id attributes (~55% of table bytes) are dead weight. Inline
      // style attributes stay for fidelity (colspan/rowspan are kept).
      const $lean = $table.clone();
      $lean.find("*").removeAttr("class").removeAttr("id");
      $lean.removeAttr("class").removeAttr("id");
      tableHtml = sanitizeHtml($.html($lean), TABLE_SANITIZE);
    }

    // Normalize key: container (S3.T2) and its panel (S3.T2.fig1) share a
    // logical figure/table — merge by the shortest id prefix among siblings.
    // kind is part of the key so `Figure 2` and `Table 2` never collide.
    const key = `${kind}|${label.toLowerCase()}|${number ?? ""}|${panelKey}`;
    const existing = merged.get(key);
    if (existing) {
      // Merge: append any new panel images; images win over tableHtml.
      // Caption differences for panels are ignored (same figure/table).
      if (rawImageUrls.length > 0) {
        const globalIndex = new Map<string, number>();
        for (const url of rawImageUrls) {
          if (!existing.imageUrls.includes(url)) {
            existing.imageUrls.push(url);
          }
          globalIndex.set(url, existing.imageUrls.indexOf(url));
        }
        const mappedRows = panelRows
          .map((row) =>
            row
              .map((local) => globalIndex.get(rawImageUrls[local]) ?? -1)
              .filter((idx) => idx >= 0),
          )
          .filter((row) => row.length > 0);
        if (existing.panelRows.length === 0) {
          existing.panelRows = mappedRows;
        } else if (existing.panelRows.length === 1 && mappedRows.length === 1) {
          // Side-by-side split panels stay one row.
          existing.panelRows[0].push(...mappedRows[0]);
        } else {
          existing.panelRows.push(...mappedRows);
        }
        existing.tableHtml = null; // image wins over table
      } else if (!existing.tableHtml && tableHtml && existing.imageUrls.length === 0) {
        existing.tableHtml = tableHtml;
      }
      // Keep the longest caption (most informative panel)
      if (caption.length > existing.caption.length) existing.caption = caption;
    } else {
      merged.set(key, {
        caption,
        label,
        number,
        kind,
        imageUrls: rawImageUrls,
        panelRows,
        tableHtml,
      });
    }
  });

  const figures: Figure[] = [...merged.values()].map((m, i) => ({
    id: `f${i + 1}`,
    label: m.label,
    number: m.number,
    kind: m.kind,
    caption: m.caption,
    imageUrl: m.imageUrls[0] ?? null,
    // Single-panel figures keep the legacy shape; multi-panel figures list
    // every panel so the reader can render left + right halves together.
    ...(m.imageUrls.length > 1 ? { imageUrls: [...m.imageUrls] } : {}),
    // Stacked multi-row figures record their grouping; one-row figures omit it.
    ...(m.imageUrls.length > 1 && m.panelRows.length > 1
      ? { panelRows: m.panelRows.map((row) => [...row]) }
      : {}),
    tableHtml: m.tableHtml,
  }));

  return {
    source: "arxiv",
    sourceId: arxivId,
    title,
    authors,
    paragraphs,
    figures,
    paraFigureMap: {},
    ...(sections.length ? { sections } : {}),
  };
}

type OpenRouterResponse = {
  choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
};

/**
 * Deterministic regex mapping: scan each paragraph for "Figure N" / "Fig. N"
 * / "Table N" citations (including ranges like "Figures 46–50") and link to
 * the matching figures by number. Free, instant, and more accurate than the
 * LLM for explicit citations. See comparison data: regex found 43 mappings
 * vs LLM's 37 on 2203.02155, with only 1 LLM-only catch (ps183 range).
 */
export function buildRegexFigureMap(
  paragraphs: Paragraph[],
  figures: Figure[],
): Record<string, string[]> {
  // Index by (kind, number) so `Figure 2` only links fig f2 and `Table 2`
  // only links table f5 — papers number figures and tables independently.
  const figByKindNumber = new Map<string, string[]>();
  for (const f of figures) {
    if (f.number != null) {
      const key = `${f.kind}:${f.number}`;
      const existing = figByKindNumber.get(key) ?? [];
      existing.push(f.id);
      figByKindNumber.set(key, existing);
    }
  }

  const map: Record<string, string[]> = {};
  // Capture the kind prefix: "Figure 1" → figure, "Table 1" → table, "Fig. 3" → figure.
  const pattern = /(Figures?|Figs?\.?|Tables?)\s*(\d+)(?:\s*[–—-]\s*(\d+))?/gi;

  for (const p of paragraphs) {
    const found = new Set<string>();
    let m: RegExpExecArray | null;
    pattern.lastIndex = 0;
    while ((m = pattern.exec(p.text)) !== null) {
      const kind = m[1].toLowerCase().startsWith("table") ? "table" : "figure";
      const start = parseInt(m[2], 10);
      const end = m[3] ? parseInt(m[3], 10) : start;
      for (let n = start; n <= Math.min(end, start + 9); n++) {
        const ids = figByKindNumber.get(`${kind}:${n}`);
        if (ids) ids.forEach((id) => found.add(id));
      }
    }
    if (found.size > 0) map[p.id] = [...found];
  }
  return map;
}

/**
 * Generate a 1–2 sentence plain-English explanation for each figure using
 * Muse Ember. Batched (10 figures/call, parallel). Each figure gets its
 * caption + up to 3 citing paragraphs as context. Returns {figId: gloss}.
 * On any failure returns {} — captions still render, reader unaffected.
 */
export async function buildFigureExplanations(
  paragraphs: Paragraph[],
  figures: Figure[],
  paraFigureMap: Record<string, string[]>,
): Promise<Record<string, string>> {
  if (figures.length === 0) return {};

  // Feature flag (fail-closed): explanations run only when explicitly enabled
  // AND a key is configured. This keeps a misconfigured deploy from silently
  // becoming an open proxy to a paid model.
  if (process.env.ENABLE_EXPLANATIONS !== "true") {
    console.log("Explanations disabled (set ENABLE_EXPLANATIONS=true to enable)");
    return {};
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.warn("OPENROUTER_API_KEY not set; skipping explanations");
    return {};
  }

  // Invert the map: figureId -> [paragraphs that cite it]
  const citing: Record<string, Paragraph[]> = {};
  for (const [paraId, figIds] of Object.entries(paraFigureMap)) {
    const p = paragraphs.find((x) => x.id === paraId);
    if (!p) continue;
    for (const fid of figIds) {
      (citing[fid] ??= []).push(p);
    }
  }

  const system = [
    "You explain scientific figures to non-expert readers.",
    "For each figure, write one or two sentences in plain English explaining what the figure shows and its significance in the paper.",
    'Return ONLY a compact JSON object (no markdown fences): {"f1":"...","f2":"..."}',
    "Use the caption and citing paragraph text provided for each figure.",
    "Do not hallucinate numbers beyond what the caption/text state.",
  ].join("\n");

  // Small batches: 10 figures × (caption + 3 cites) is ~4k prompt tokens,
  // and this reasoning model spends ~2k on hidden reasoning. A 3000 budget
  // truncates mid-JSON ("Unterminated string"). Use 8/batch + 8000 budget.
  const BATCH = 8;
  const combined: Record<string, string> = {};

  const batches: Figure[][] = [];
  for (let i = 0; i < figures.length; i += BATCH) {
    batches.push(figures.slice(i, i + BATCH));
  }

  const results = await Promise.allSettled(
    batches.map(async (batch) => {
      const fText = batch
        .map((f) => {
          const cites = (citing[f.id] ?? [])
            .slice(0, 3)
            .map((p) => p.text.slice(0, 400))
            .join(" ");
          return `${f.id} (${f.label}): ${f.caption.slice(0, 400)}${cites ? `\n  Cited: ${cites}` : ""}`;
        })
        .join("\n");

      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "http://localhost:3000",
          "X-Title": "arxiv-reader",
        },
        body: JSON.stringify({
          model: "meta/muse-ember",
          messages: [
            { role: "system", content: system },
            { role: "user", content: fText },
          ],
          temperature: 0.3,
          max_tokens: 8000,
        }),
        signal: AbortSignal.timeout(120_000),
      });

      if (!res.ok) {
        console.error(`OpenRouter ${res.status} explanation batch (skipped)`);
        return {} as Record<string, string>;
      }

      const json = (await res.json()) as OpenRouterResponse;
      const content = json.choices?.[0]?.message?.content ?? "";
      if (!content) {
        console.error("OpenRouter empty content (explanation batch skipped)");
        return {} as Record<string, string>;
      }

      const cleaned = content
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/```\s*$/i, "")
        .trim();

      try {
        const parsed = JSON.parse(cleaned) as Record<string, string>;
        const out: Record<string, string> = {};
        const figIds = new Set(batch.map((f) => f.id));
        for (const [fid, gloss] of Object.entries(parsed)) {
          if (figIds.has(fid) && typeof gloss === "string" && gloss.trim()) {
            out[fid] = gloss.trim();
          }
        }
        return out;
      } catch (err) {
        console.error("Explanation batch JSON parse failed:", err);
        return {} as Record<string, string>;
      }
    }),
  );

  for (const r of results) {
    if (r.status === "fulfilled") Object.assign(combined, r.value);
    else console.error("Explanation batch failed:", r.reason);
  }
  console.log(`Figure explanations: ${Object.keys(combined).length}/${figures.length}`);
  return combined;
}

/** Full pipeline: extract paper, map via regex, attach explanations. */
export async function processPaper(
  arxivId: string,
  html: string,
  baseUrl = ARXIV_HTML_BASE,
): Promise<ReaderData> {
  const paper = extractPaper(html, arxivId, baseUrl);

  // Regex mapping — free, instant, deterministic, and more accurate than
  // the LLM for explicit citations on the one paper we measured (43 vs 37).
  paper.paraFigureMap = buildRegexFigureMap(paper.paragraphs, paper.figures);

  // Figure explanations (Muse Ember) — failure-safe, doesn't block the reader.
  const explanations = await buildFigureExplanations(
    paper.paragraphs,
    paper.figures,
    paper.paraFigureMap,
  );
  for (const f of paper.figures) {
    if (explanations[f.id]) f.explanation = explanations[f.id];
  }

  return paper;
}

/**
 * Strip server-only fields before caching/responding. Paragraph plain text is
 * only used by regex mapping and explanations; the client renders `html`.
 * On 2203.02155 this drops ~95KB of the ~619KB payload.
 */
export function toClientPayload(paper: ReaderData): ReaderPayload {
  return {
    ...paper,
    paragraphs: paper.paragraphs.map((p) => ({
      id: p.id,
      html: p.html,
      mathTex: p.mathTex,
    })),
  };
}
