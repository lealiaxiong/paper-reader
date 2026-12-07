# Agent Assist design notes

Status: design rationale, deliverables, and phasing history. The stable contract
is [Agent Assist](../agent-assist.md); per-surface install steps are in
[Agent Assist setup](../agent-assist-setup.md); concrete routes, payloads, and
errors are in the [handoff API reference](../handoff-api.md).

## Problem

Three pressures converge:

1. **PDF-only papers.** Many papers have no arXiv HTML and no ar5iv conversion. Today `fetchPaperHtml` (`src/lib/paper.ts`) throws when both providers lack LaTeXML markup, so these papers cannot be read at all. Users also want to read PDFs they already have access to.
2. **Figure explanations cost API tokens.** `buildFigureExplanations` calls OpenRouter (`meta/muse-ember`) and bills the deploy owner for every paper.
3. **Users already have a model.** Users already pay for inference through their own agent/subscription and work inside it daily.

## Key constraint

A user's Claude/ChatGPT/OpenCode entitlement is **not API access**. We cannot spend it from our server. Therefore the extraction must happen *inside the user's client*, using the user's quota. Our server only receives the structured result, validates it, hands it off briefly, and serves it to the existing reader.

That inverts the pipeline: instead of `server → arXiv → LLM → client`, we get `user's agent → tool call → server handoff → existing client`.

## Why OpenCode first

OpenCode is a better v1 than a chat app because it is an agentic CLI, not just a chat window:

- **Native PDF input.** OpenCode's `read` tool returns PDFs as file attachments, so a vision-capable provider can read pages directly.
- **Shell + filesystem.** It can run bundled scripts to rasterize pages for its own reading (`pdftoppm`, `pdfimages`, `mutool`, or `pdfjs-dist`); figure crops are rendered by the app, not uploaded. Web chat connectors cannot do this; only desktop/CLI agents that run a local process can.
- **Skills and local MCP are first-class.** A skill carries the instructions + scripts; a local stdio MCP server exposes typed tools. No public connector hosting required for v1.
- **Bring-your-own provider.** It runs on whatever the user configured (`opencode auth login`, Copilot, local models), so inference never bills the deploy owner.
- **Live contract.** The skill can point the model at `src/lib/types.ts` and `src/lib/paper.ts`, so the schema is self-documenting and stays in sync.
- **Trade-off:** smaller, developer-heavy audience than Claude/ChatGPT. That is acceptable for a v1 that proves the pipeline; Claude follows with the same contract.

## Client surfaces (v2/v3 direction)

The publish contract is transport-agnostic (`paper_format`, `publish_paper`,
`publish_explanations` against `POST /api/publish` + `POST /api/explanations`),
so Claude/ChatGPT mostly need *packaging*, not a new server:

| Surface | Transport today | What's left |
| --- | --- | --- |
| Claude Desktop / Code | **Local stdio** — same `paper-reader-mcp` binary already works unmodified; serve it via the installer | Claude-flavored skill wording + install docs in the tools package |
| ChatGPT desktop | **Local stdio** — same binary (desktop runs local MCP servers) | Same as above; no remote host needed |
| Claude web / ChatGPT web | **Hosted remote connector** (HTTPS) — needed because web clients have no shell/local process | Shipped (M10c): PRM discovery + consent + allowlist; PDF fetch via arXiv or the Paper Reader PDF proxy, full-page figures without `bbox` |
| ChatGPT web plans | Remote connector, but write tools are plan-gated (Business/Enterprise Edu full; Pro read-only) | Expect desktop as the personal-plan on-ramp; web as admin workspaces |

Sequence: stdio reuse first (nearly free — same binary, new docs), remote
connector later (auth/session surface, tolls/audit, and the M6 credential
migration all land together).

### Hosted connector (M10b shipped; M10c discovery shipped in 0.10.0+)

`POST /api/mcp` — Streamable HTTP in the same app, stateless, same three
tools. Identity is the caller's **Supabase session/OAuth access token**
(Bearer) or session cookie; `pr_` agent keys are also accepted as a
fallback; no long-lived publisher token is forwarded.
Tools run the identical in-app ingest, so rate limits, quotas, sanitization,
and takedown behave the same as the stdio path.

RFC 9728 protected-resource metadata (`/.well-known/oauth-protected-resource`
+ path form), `WWW-Authenticate` challenges, the `/oauth/consent` consent
page with a redirect-host allowlist, and **Connected apps** revocation in
`/account` are implemented (see
[`docs/internal/claude-web-oauth.md`](./claude-web-oauth.md)). Hosted
`paper_format` serves a remote variant (immediate `publish_paper`, no
file-save), enforces a 2MB budget with an `html: ""` fallback, and requires
`pdfPage` to name the graphic page. The Phase 0 PDF spike passed — Claude
fetches the arXiv PDF with no upload, falling back to
`https://paper-reader-omega.vercel.app/api/pdf/arxiv/<id>` when arXiv
rate-limits its fetcher.

## Architecture (OpenCode v1)

```
OpenCode (user's provider = user's quota)
   ├─ skill: paper-reader          (how to read + emit our format)
   ├─ read <pdf>                   (native PDF attachment, or script fallback)
   ├─ scripts/crop-figures.mjs     (page rasters to help the model read, optional)
   └─ MCP tools (local stdio)
        └─ publish_paper(payload)   -> https://<app>/read/arxiv/<id>?h=<slug>
            │
paper-reader MCP server
   ├─ validate against ReaderPayload schema
   ├─ re-sanitize all HTML server-side (never trust model output)
   ├─ store an ephemeral handoff (short TTL; never the paper cache)
   └─ return URL
            │
paper-reader app
   └─ renders the existing components unchanged
```

## Deliverables (OpenCode v1)

### Skill

Location (project or global):

```
.opencode/skills/paper-reader/SKILL.md
.opencode/skills/paper-reader/scripts/crop-figures.mjs
```

Frontmatter:

```markdown
---
name: paper-reader
description: Use when the user wants to read a PDF-only, user-uploaded, or non-arXiv paper in Paper Reader, or write “In short” figure notes with their own model.
---
```

Skill flow:

1. Detect input: a local PDF path, an arXiv ID, or a URL.
2. If the paper has arXiv HTML, prefer the existing deterministic app (`/read/arxiv/<id>`) and only offer “In short” note backfill.
3. Otherwise `read` the PDF (native attachment). If the provider cannot take PDFs, run `crop-figures.mjs` to emit per-page PNGs for reading; figure images are not uploaded.
4. Emit the payload per the contract above, copying captions verbatim.
5. Call `publish_paper(...)`; for raster figures set `pdfPage`/`bbox` so the app can crop from the streamed PDF.
6. Return the URL to the user.

Ship 1–2 worked examples (a small invented paper, not copyrighted text) so the model sees the exact output.

### MCP server

Same code later exposed over two transports: **local stdio** (OpenCode, v1) and **remote HTTP** (Claude, v2).

| Tool | Purpose |
| --- | --- |
| `paper_format()` | Returns the JSON schema + a worked example so the model emits the right shape. |
| `publish_paper({ arxivId, title, authors, paragraphs, figures, paraFigureMap? })` | Validates, sanitizes, creates an ephemeral handoff, returns `{ url }`. Idempotent per publisher + content hash. |
| `publish_explanations(paperUrl, { f1: "…" })` | Writes an ephemeral “In short” note overlay (or updates a handoff). Replaces the OpenRouter call with the user's quota. |
| `fetch_arxiv_pdf(id)` *(optional)* | Returns the PDF as a resource so the user need not upload it. |

OpenCode config (`opencode.json`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "paper-reader": {
      "type": "local",
      "command": ["npx", "-y", "paper-reader-mcp"],
      "environment": {
        "PAPER_READER_URL": "https://paper-reader.example",
        "PAPER_READER_TOKEN": "{env:PAPER_READER_TOKEN}"
      }
    }
  }
}
```

Restart OpenCode after adding the config; it is not hot-reloaded.

## Claude (v2)

Same contract; the delivery surface decides how much image work is possible. Claude has three relevant surfaces:

| Surface | Host shell? | MCP transport | Figure strategy |
| --- | --- | --- | --- |
| Claude Desktop | Yes — local MCP runs as a local process | local stdio | `pdfPage`/`bbox` + PDF.js crop |
| Claude Code (CLI) | Yes — full local shell; skill scripts run via bash | local stdio | `pdfPage`/`bbox` + PDF.js crop |
| claude.ai (web) | No host access; sandboxed bash/code-exec only | remote HTTP connector | `pdfPage`/`bbox` + PDF.js crop, or a server-side renderer |

Notes:

- **Agent Skill** at `.claude/skills/paper-reader/SKILL.md` (or the claude.ai zip upload) plus a **remote MCP connector** for the web surface.
- The user attaches the PDF in chat; Claude reads it natively.
- Figures always render from the streamed arXiv PDF via `pdfPage`/`bbox`; Desktop/Code can rasterize pages to help the model read, but do not upload crops.
- Ship the remote HTTP transport of the same MCP server; tool signatures are identical.

## ChatGPT (v3)

Same contract; **a Custom GPT is not required**. Current options (as of 2026):

- **ChatGPT web:** Plugins → Add custom MCP server (remote HTTPS, no Developer Mode needed). Plan gating is the catch: full read *and write* is Business/Enterprise/Edu, Pro is read/fetch on web, Plus is unclear. Because `publish_paper` is a write tool, web personal plans are a poor fit.
- **ChatGPT desktop app:** runs local stdio MCP servers from the shared Codex `config.toml`/Settings → MCP servers, available on Plus and up. This is the preferred personal-plan route and reuses the OpenCode local transport.
- **Workspace route:** Business/Edu admins publish the remote connector org-wide.

Treat it as a port of the same contract, not a rewrite.

## Quality position

- Keep the deterministic arXiv path as the primary source. Agent Assist is for PDF-only, non-arXiv, and user uploads.
- LLM extraction is best-effort; the validation + sanitization layer is what makes it safe to accept.
- The single highest-ROI slice is `publish_explanations`: it removes the OpenRouter bill with no PDF work and reuses the existing deterministic extraction.

## Phasing

1. **OpenCode figure-note backfill** — skill + `publish_explanations` + publish route. Fastest win: eliminates the API token cost.
2. **OpenCode PDF ingestion** — `read`-based extraction + `crop-figures.mjs` + `pdfPage`/`bbox` figures + ephemeral handoff. Solves PDF-only papers.
3. **Local MCP packaging** — publish `paper-reader-mcp` to npm, document `opencode.json` + skill install.
4. **Claude v2** — remote HTTP transport, Agent Skill, `pdfPage`/`bbox` + PDF.js crop rendering.
5. **ChatGPT v3** — instruction layer port once connector support settles.

## Resolved decisions

- Handoff lifetime: short TTL (6h default, 24h cap).
- Handoff sharing: capability link for reading; mutations require the publisher token. No IP binding.
- Figures: no asset store in v1; render `pdfPage`/`bbox` crops from the streamed PDF.
- “In short” notes: `?e=` overlay by default, optional `localStorage` mirror; inline for Agent Assist papers.
- Dedupe: publisher-scoped content hash.
- Recheck: none in v1; short TTL plus the publish-time HTML check.

## Remaining open questions

- Bbox accuracy, especially on vector figures: confirm during the M0 spike and fall back to a full page.
- Attribution/licensing when a user publishes a PDF they uploaded; show a "user-provided" badge in the reader.
- Distribution beyond npm: Claude skill marketplace / OpenCode skill registry, and a one-command installer.
