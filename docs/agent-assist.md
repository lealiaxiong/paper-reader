# Agent Assist contract

Status: OpenCode (v1) shipped; Claude (v2) and ChatGPT (v3) are next. The contract is client-agnostic; only the delivery layer changes.

This document is the stable contract: what the agent emits, what the server enforces, and what the reader renders. Design rationale, deliverables, and phasing live in [Agent Assist design notes](./internal/agent-assist-design.md). Per-surface install steps live in [Agent Assist setup](./agent-assist-setup.md).

## Use cases

Agent Assist covers two related jobs, both done inside the user's agent with the
user's quota:

1. **PDF-only papers.** The agent reads a PDF and publishes a validated
   `ReaderPayload`; Paper Reader sanitizes it, hands it off briefly (or stores a
   durable library copy), and renders it in the existing reader.
2. **“In short” figure notes.** The agent writes 1–2 sentence plain-English
   notes for a paper's figures and tables — including papers Paper Reader
   already parsed deterministically. Notes arrive as a short-lived overlay
   (`?e=`) or inline on an agent-parsed paper; `publish_explanations` can
   update an existing handoff (`?h=`) or owned durable library copy (`?d=`)
   in place.

Both jobs use the same three MCP tools — `paper_format`, `publish_paper`, and
`publish_explanations` — against `POST /api/publish` and
`POST /api/explanations`.

## Data contract

Reuse the existing types in `src/lib/types.ts`; the renderer already consumes `ReaderPayload`:

```ts
interface ReaderPayload {
  source: SourceId;              // stays "arxiv" in v1
  sourceId: string;              // arXiv id
  title: string;
  authors: string[];
  paragraphs: { id: string; html: string; mathTex: string[] }[];
  figures: Figure[];
  paraFigureMap: Record<string, string[]>; // paraId -> figureId[]
}
```

### Contract rules the model must follow

- `paragraphs[].html` uses only the tags allowed by `PARAGRAPH_SANITIZE` (`src/lib/paper.ts`): `a, b, i, em, strong, cite, sub, sup, code, span, br`. No styles, no ids, no scripts.
- Inline math is emitted as `@@K{n}@@` placeholders; the raw TeX goes in `mathTex[n]`, in order. The existing client renders KaTeX, so this path is unchanged.
- Citations use `@@R{r1}@@` placeholders in paragraph HTML with the visible label in `text`; `bibliography` entries (`r1`, `r2`, …, `label`, plain-text `text`, optional `url`) are validated and resolved server-side to external links. The reader renders a References section when a bibliography is present.
- Sections (`s1`, `s2`, …, `title`, `level` 1–3, `paragraphId`) anchor the reader table of contents to the first paragraph of each section; deterministic papers derive them from LaTeXML headings.
- `paragraphs[].id` is `p1`, `p2`, …; `figures[].id` is `f1`, `f2`, ….
- Each paragraph also carries a plain `text` field (input-only; used for the regex map and page alignment). It is not part of `ReaderPayload` and is dropped after validation.
- Captions are copied **verbatim** from the paper. The model may add `explanation`, but must not invent numbers.
- `paraFigureMap` may be produced by the model, but the server always **recomputes** it with `buildRegexFigureMap` so it stays deterministic and quote-safe. The model's map is only a fallback for captions that regex misses (e.g. "the chart below").
- Text lengths are capped server-side per field (see [`docs/handoff-api.md`](./handoff-api.md)).

### Figure source

- **All clients (v1):** figures carry optional `pdfPage` + normalized `bbox`; the app renders the crop client-side with PDF.js from the streamed arXiv PDF. Nothing is uploaded or stored.
- OpenCode can still rasterize pages locally to help the model read them, but that output is not uploaded.

```ts
interface Figure {
  // ...existing fields...
  pdfPage?: number;                          // 1-based page in the source PDF (streamed)
  bbox?: [number, number, number, number];   // normalized x, y, w, h in [0,1]
}
```

Precedence when rendering a figure: `tableHtml` -> `pdfPage` crop -> caption only. `imageUrl` remains for the deterministic HTML path and is rejected for Agent Assist in v1.

## Server behavior

`POST /api/publish` and `POST /api/explanations` are the ingest surface. In
both cases the server authenticates and rate-limits the caller, validates shape
and byte caps, re-sanitizes all HTML and table markup, and recomputes the
paragraph→figure map with `buildRegexFigureMap`. A PDF publish is refused when
deterministic HTML or ar5iv exists, and title/authors are checked against the
arXiv metadata API.

Accepted results are stored as a short-lived handoff under an unguessable slug.
They never write the shared `paper:*` cache. Publishing with an account-issued
agent key also stores a durable, owner-scoped library copy. Concrete requests,
responses, status codes, TTLs, and storage layout are in the
[handoff API reference](./handoff-api.md).

## Security and abuse

- **Sanitization is mandatory and server-side.** Model output never bypasses `sanitize-html`.
- **No external image URLs** in v1; Agent Assist figures render from the streamed arXiv PDF, and the PDF endpoint stays same-origin.
- **Rate limit** the publish and explanation routes (reuse `src/lib/ratelimit.ts`) and cap payload size.
- **Short TTL + unguessable capability slug** keeps the no-accounts model intact; nothing is discoverable by paper ID. Reads are capability-only; mutations require the publisher token.
- **User-initiated only.** The client calls our tool, never the reverse. Do not automate calls into consumer accounts.
- **Do not log** payloads or PDF URLs with capability params; treat them as user content.

## Related docs

- [Agent Assist design notes](./internal/agent-assist-design.md) — why OpenCode first, architecture, deliverables, phasing, open questions.
- [Agent Assist setup](./agent-assist-setup.md) — OpenCode, Claude Desktop/Code, Claude web, and ChatGPT Desktop installs.
- [Handoff API](./handoff-api.md) — routes, payloads, TTLs, errors, and storage.
- [Claude web OAuth plan](./internal/claude-web-oauth.md) — hosted connector implementation notes.
