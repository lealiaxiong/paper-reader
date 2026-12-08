const INSTRUCTIONS_HEAD = `Return a JSON Schema describing the Paper Reader publish payload and a compact worked example.

The payload is an object with:
{
  "arxivId": "2401.01234",
  "title": "Paper title",
  "authors": ["First Author", "Second Author"],
  "paragraphs": [
    {"id": "p1", "text": "Plain paragraph text used for mapping.", "html": "Allowed <b>inline</b> HTML.", "mathTex": []}
  ],
  "figures": [
    {
      "id": "f1",
      "label": "Figure 1",
      "number": 1,
      "kind": "figure",
      "caption": "Figure 1: Verbatim caption.",
      "pdfPage": 2,
      "bbox": [0.1, 0.2, 0.5, 0.4]
    }
  ],
  "paraFigureMap": {"p1": ["f1"]},
  "sections": [{"id": "s1", "title": "Introduction", "level": 1, "paragraphId": "p1"}],
  "bibliography": [{"id": "r1", "label": "[1]", "text": "Full reference text. arXiv:2401.01234"}],
  "client": {"name": "opencode", "model": "model-name", "skillVersion": "0.1.0"}
}

Rules:
- Paragraph ids are p1, p2, ... in reading order; figure ids are f1, f2, ...
- html may use only a, b, i, em, strong, cite, sub, sup, code, span, br. No scripts, styles, ids, event handlers, or external image URLs.
- Inline math uses @@K0@@, @@K1@@, ... in html; raw TeX strings are in mathTex in the same order.
- Citations use @@R{r1}@@, @@R{r2}@@, ... in html and the matching visible label in text; bibliography entries use id r1, r2, ..., label, plain-text text, and optional url.
- Sections use id s1, s2, ..., title, level (1-3), and paragraphId pointing at the section's first paragraph, for the reader table of contents.
- Captions are verbatim. Never invent numbers.
- Every figure has either tableHtml or a 1-based pdfPage for the page containing the figure graphic itself (title page = p1), which can differ from the page carrying the caption; optionally a normalized bbox [x, y, width, height] in [0, 1].
- imageUrl/imageUrls/panelRows are not accepted in v1.
- The server recomputes paraFigureMap; include it only to fill gaps.
- Payload budget is 2 MB. For long papers, set html to "" for plain paragraphs (the server falls back to text) instead of duplicating text in html.`;

const LOCAL_SAVE_BULLET = `- Before publishing, ask the user where to save the payload as a JSON file. The suggested default is ~/Documents/paper-reader/payloads/paper-reader-<arxivId>.json; use the user-approved location and do not save it in the Paper Reader repository unless requested. On expiry, re-send that saved payload instead of extracting the PDF again.`;
const REMOTE_SAVE_BULLET = `- Call publish_paper immediately with the payload. Do not ask the user for a file location and do not save JSON to disk — remote connectors have no filesystem.`;
const REMOTE_PDF_BULLET = `- Fetch the PDF from https://arxiv.org/pdf/<id>. If arXiv rate-limits the fetch, use the Paper Reader proxy at the same host as this MCP endpoint: /api/pdf/arxiv/<id>. Do not ask the user to upload the PDF.`;
const INSTRUCTIONS_TAIL = `- Before parsing a PDF or adding "In short" notes, call find_library_paper with the arXiv ID; if it returns found: true, reuse that ?d= URL instead of republishing.
- A publish is accepted only for PDF-only arXiv papers. If arXiv HTML or ar5iv exists, use the normal reader instead.
- For "In short" figure notes on a paper that already has a reader, use publish_explanations; it accepts deterministic HTML papers, updates an Agent Assist handoff in place for ?h= URLs, and updates an owned durable library copy in place for ?d= URLs.`;

export const INSTRUCTIONS = `${INSTRUCTIONS_HEAD}\n${LOCAL_SAVE_BULLET}\n${INSTRUCTIONS_TAIL}`;
export const REMOTE_INSTRUCTIONS = `${INSTRUCTIONS_HEAD}\n${REMOTE_PDF_BULLET}\n${REMOTE_SAVE_BULLET}\n${INSTRUCTIONS_TAIL}`;

export const EXAMPLE: Record<string, unknown> = {
  arxivId: "2401.01234",
  title: "Invented example with math and a vector figure",
  authors: ["Jane Example", "Alex Sample"],
  paragraphs: [
    {
      id: "p1",
      text: "The loss falls from 0.90 to 0.42 as shown in Figure 1 [1].",
      html: "The loss falls from 0.90 to @@K0@@ as shown in <b>Figure 1</b> @@R{r1}@@.",
      mathTex: ["0.42"],
    },
  ],
  figures: [
    {
      id: "f1",
      label: "Figure 1",
      number: 1,
      kind: "figure",
      caption: "Figure 1: Training loss by epoch.",
      pdfPage: 2,
      bbox: [0.12, 0.18, 0.76, 0.52],
    },
  ],
  paraFigureMap: { p1: ["f1"] },
  sections: [
    { id: "s1", title: "Introduction", level: 1, paragraphId: "p1" },
  ],
  bibliography: [
    {
      id: "r1",
      label: "[1]",
      text: "Jane Example and Alex Sample. Invented example with math and a vector figure. arXiv:2401.01234",
    },
  ],
  client: { name: "opencode", model: "model-name", skillVersion: "0.1.0" },
};

export const SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["arxivId", "title", "authors", "paragraphs", "figures"],
  properties: {
    arxivId: { type: "string", pattern: "^\\d{4}\\.\\d{4,5}$" },
    title: { type: "string", minLength: 1, maxLength: 500 },
    authors: {
      type: "array",
      minItems: 1,
      maxItems: 100,
      items: { type: "string", minLength: 1, maxLength: 200 },
    },
    paragraphs: {
      type: "array",
      minItems: 1,
      maxItems: 500,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "text", "html", "mathTex"],
        properties: {
          id: { type: "string", pattern: "^p[1-9][0-9]*$" },
          text: { type: "string", minLength: 1, maxLength: 20000 },
          html: { type: "string", maxLength: 100000 },
          mathTex: {
            type: "array",
            maxItems: 100,
            items: { type: "string", maxLength: 4000 },
          },
        },
      },
    },
    figures: {
      type: "array",
      maxItems: 100,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "label", "number", "kind", "caption"],
        properties: {
          id: { type: "string", pattern: "^f[1-9][0-9]*$" },
          label: { type: "string", minLength: 1, maxLength: 100 },
          number: { type: ["integer", "null"], minimum: 0 },
          kind: { enum: ["figure", "table"] },
          caption: { type: "string", minLength: 1, maxLength: 5000 },
          tableHtml: { type: ["string", "null"], maxLength: 200000 },
          explanation: { type: "string", maxLength: 500 },
          pdfPage: { type: "integer", minimum: 1, maximum: 200 },
          bbox: {
            type: "array",
            items: { type: "number", minimum: 0, maximum: 1 },
            minItems: 4,
            maxItems: 4,
          },
        },
        allOf: [
          {
            if: { required: ["bbox"] },
            then: { required: ["pdfPage"] },
          },
        ],
      },
    },
    paraFigureMap: {
      type: "object",
      additionalProperties: {
        type: "array",
        maxItems: 20,
        items: { type: "string", maxLength: 40 },
      },
    },
    sections: {
      type: "array",
      maxItems: 100,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "title", "level", "paragraphId"],
        properties: {
          id: { type: "string", pattern: "^s[1-9][0-9]*$" },
          title: { type: "string", minLength: 1, maxLength: 200 },
          level: { type: "integer", minimum: 1, maximum: 3 },
          paragraphId: { type: "string", pattern: "^p[1-9][0-9]*$" },
        },
      },
    },
    bibliography: {
      type: "array",
      maxItems: 200,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "label", "text"],
        properties: {
          id: { type: "string", pattern: "^r[1-9][0-9]*$" },
          label: { type: "string", minLength: 1, maxLength: 200 },
          text: { type: "string", minLength: 1, maxLength: 2000 },
          url: { type: "string", maxLength: 2000 },
        },
      },
    },
    client: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: { type: "string", maxLength: 80 },
        model: { type: "string", maxLength: 120 },
        skillVersion: { type: "string", maxLength: 40 },
      },
    },
  },
};

export interface PublishResult {
  slug: string;
  url: string;
  expiresAt: string;
  deduped: boolean;
  libraryUrl?: string;
}

export interface PublishError {
  code: string;
  message: string;
  details?: unknown;
}

function errorMessage(body: unknown, status: number): string {
  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    typeof (body as { error?: { message?: unknown } }).error === "object" &&
    (body as { error: { message?: unknown } }).error !== null &&
    typeof (body as { error: { message?: unknown } }).error.message ===
      "string"
  ) {
    return (body as { error: { message: string } }).error.message;
  }
  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    typeof (body as { error?: unknown }).error === "string"
  ) {
    return (body as { error: string }).error;
  }
  return `Paper Reader publish failed (${status})`;
}

export interface ClientConfig {
  baseUrl: string;
  token: string;
}

export const DEFAULT_PAPER_READER_URL =
  "https://paper-reader-omega.vercel.app";

export function configFromEnv(
  env: Partial<NodeJS.ProcessEnv> = process.env,
): ClientConfig {
  const rawUrl = env.PAPER_READER_URL?.trim() || DEFAULT_PAPER_READER_URL;
  const token = env.PAPER_READER_TOKEN?.trim() ?? "";
  if (!rawUrl) throw new Error("PAPER_READER_URL is required");
  if (!token) throw new Error("PAPER_READER_TOKEN is required");

  let baseUrl: URL;
  try {
    baseUrl = new URL(rawUrl);
  } catch {
    throw new Error("PAPER_READER_URL must be an absolute URL");
  }

  if (baseUrl.protocol !== "https:" && baseUrl.hostname !== "localhost") {
    throw new Error("PAPER_READER_URL must use https, except for localhost");
  }

  return { baseUrl: baseUrl.toString().replace(/\/$/, ""), token };
}

export async function publishPaper(
  config: ClientConfig,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<PublishResult> {
  const res = await fetchImpl(`${config.baseUrl}/api/publish`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${config.token}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60_000),
  });

  const body = await res.json().catch(() => null);
  if (!res.ok || !body || typeof body !== "object") {
    const error = body as { error?: PublishError };
    throw new Error(
      `${errorMessage(body, res.status)}${
        error?.error?.code ? ` [${error.error.code}]` : ""
      }`,
    );
  }

  const result = body as PublishResult;
  if (typeof result.url !== "string" || typeof result.slug !== "string") {
    throw new Error("Paper Reader publish response was malformed");
  }
  return result;
}

export function formatPaperFormat(options?: { surface?: "local" | "remote" }): string {
  return [
    options?.surface === "remote" ? REMOTE_INSTRUCTIONS : INSTRUCTIONS,
    "",
    "JSON Schema:",
    JSON.stringify(SCHEMA, null, 2),
    "",
    "Worked example:",
    JSON.stringify(EXAMPLE, null, 2),
  ].join("\n");
}

export interface ExplanationsResult {
  slug: string;
  url: string;
  expiresAt?: string;
  updatedAt?: string;
  durable?: boolean;
  updated?: boolean;
}

export interface PublishExplanationsInput {
  paperUrl: string;
  explanations: Record<string, string>;
  client?: { name?: string; model?: string; skillVersion?: string };
}

export interface LibraryPaperResult {
  found: boolean;
  slug?: string;
  url?: string;
  arxivId: string;
  title?: string;
  updatedAt?: string;
  hasNotes?: boolean;
  explainedFigureIds?: string[];
}

/**
 * Parse a Paper Reader paper URL into the explanations-ingest addressing:
 * `?h=<slug>` means update that handoff; `?d=<slug>` means update that
 * durable library copy; otherwise the arXiv id in `/read/arxiv/<id>` gets
 * an overlay. Accepts a full URL or a path.
 */
export function parsePaperUrl(paperUrl: string): {
  arxivId?: string;
  slug?: string;
  eSlug?: string;
  librarySlug?: string;
} {
  let url: URL;
  try {
    url = new URL(paperUrl, "https://paper-reader.example");
  } catch {
    throw new Error("paperUrl must be a valid Paper Reader paper URL");
  }
  const match = url.pathname.match(/^\/read\/arxiv\/(\d{4}\.\d{4,5})/);
  const arxivId = match?.[1];
  if (!arxivId) throw new Error("paperUrl must be a Paper Reader /read/arxiv/<id> URL");
  const h = url.searchParams.get("h") ?? undefined;
  const e = url.searchParams.get("e") ?? undefined;
  const d = url.searchParams.get("d") ?? undefined;
  return {
    arxivId,
    ...(h ? { slug: h } : {}),
    ...(e ? { eSlug: e } : {}),
    ...(d ? { librarySlug: d } : {}),
  };
}

/**
 * Owner-scoped lookup for an existing durable library copy. Only the signed-in
 * account's saved papers are considered; a `found: false` result means the
 * agent should publish (or create an overlay) instead of assuming a `?d=` link.
 */
export async function findLibraryPaper(
  config: ClientConfig,
  arxivId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LibraryPaperResult> {
  const qs = new URLSearchParams({ arxivId });
  const res = await fetchImpl(`${config.baseUrl}/api/library?${qs.toString()}`, {
    method: "GET",
    headers: {
      authorization: `Bearer ${config.token}`,
      accept: "application/json",
    },
    signal: AbortSignal.timeout(60_000),
  });

  const body: unknown = await res.json().catch(() => null);
  const error = body && typeof body === "object" && "error" in body
    ? (body as { error?: PublishError }).error
    : undefined;
  const hasResultShape = body && typeof body === "object" && "found" in body && "arxivId" in body;
  if (!res.ok || !hasResultShape) {
    throw new Error(
      `${errorMessage(body, res.status)}${
        error?.code ? ` [${error.code}]` : ""
      }`,
    );
  }
  const result = body as LibraryPaperResult;
  if (typeof result.found !== "boolean" || typeof result.arxivId !== "string") {
    throw new Error("Paper Reader library response was malformed");
  }
  if (result.found && (typeof result.slug !== "string" || typeof result.url !== "string")) {
    throw new Error("Paper Reader library response was malformed");
  }
  return result;
}

export async function publishExplanations(
  config: ClientConfig,
  input: PublishExplanationsInput,
  fetchImpl: typeof fetch = fetch,
): Promise<ExplanationsResult> {
  const { arxivId, slug, librarySlug } = parsePaperUrl(input.paperUrl);
  const payload: Record<string, unknown> = { explanations: input.explanations };
  if (input.client) payload.client = input.client;
  if (slug) {
    // A URL with both ?h= and ?d= resolves to the handoff, matching the reader.
    payload.slug = slug;
    payload.arxivId = arxivId;
  } else if (librarySlug) {
    payload.librarySlug = librarySlug;
    payload.arxivId = arxivId;
  } else {
    payload.arxivId = arxivId;
  }
  const res = await fetchImpl(`${config.baseUrl}/api/explanations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${config.token}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60_000),
  });

  const body = await res.json().catch(() => null);
  if (!res.ok || !body || typeof body !== "object") {
    const error = body as { error?: PublishError };
    throw new Error(
      `${errorMessage(body, res.status)}${
        error?.error?.code ? ` [${error.error.code}]` : ""
      }`,
    );
  }

  const result = body as ExplanationsResult;
  if (typeof result.url !== "string" || typeof result.slug !== "string") {
    throw new Error("Paper Reader explanations response was malformed");
  }
  return result;
}
