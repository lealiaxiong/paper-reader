# Paper Reader

An arXiv reader tuned for human reading: a 650px text column with the paper's figures in a rail beside it, the pair centered together on wide screens. Figures stay next to the paragraphs that cite them — no more hunting through pages to find the chart a paragraph is talking about.

Paste any arXiv link. The paper renders at reading width; as you scroll, the figure cited by the visible paragraph surfaces in the figure rail at 1280px and above, or in a bottom drawer below that. Each paper has a canonical URL (`/read/arxiv/2401.12345`), so reloads, bookmarks, and shared links reopen the same paper. When figure explanations are enabled, each figure also gets a collapsed plain-English **In short** note. Muse Ember's authorship is stated once in the figure rail or drawer, not repeated on every card.

## Features

- **650px reading column in light or dark.** Lexend for paper content at 18px/1.7, with IBM Plex Sans for interface chrome. The warm paper palette is easy on the eyes; the theme follows the OS by default, with a header toggle that persists your choice. Figures and tables always sit on a light media mat, with a slight image dim in dark mode so plots stay legible without glare.
- **Addressable paper URLs.** Opening a paper changes the address to `/read/arxiv/<id>`; refreshing, sharing, and browser back/forward all work. The source is part of the route, so future providers can live under `/read/doi/...` or `/read/openreview/...` without changing the reader.
- **ar5iv fallback.** When arXiv has no HTML version, the server tries ar5iv’s LaTeXML conversion. ar5iv is a fallback, not the canonical source, and may lag recent arXiv submissions.
- **A reading toolbar.** Once a paper is open, the header keeps its title and arXiv ID visible. **Open another** opens a URL popover without reflowing the page and navigates to the new paper’s canonical URL.
- **In-app PDF pane (closed by default).** A header **PDF** toggle docks the original PDF as a third column beside the text and figure rail on wide screens (full-screen sheet below). Scrolling the text follows the mapped PDF page by default, with a detachable **Follow** toggle, prev/next paging, a full-screen **lightbox** (⤢) for legible reading, a mobile switch, and an "Open original PDF" action. Page mapping is derived deterministically from paragraph text — never from model-supplied page numbers — and degrades gracefully when the PDF is unavailable.
- **Quiet reading highlights.** Paragraphs that cite a figure get an accent rule. The active linked paragraph adds a soft violet wash; active paragraphs with no figure links stay neutral.
- **Scroll-synced figure rail.** At 1280px and above, the reading column and figure rail are centered as one group. Whichever paragraph is centered becomes active; its cited figure(s) highlight and align to the paragraph's height. Below that, the same figures live in a persistent bottom drawer. Multiple-figure paragraphs get a carousel (`‹ 1/2 ›` + dots) that resets to the first figure when the paragraph changes and preserves your choice while scrolling within it.
- **AI figure explanations (optional).** When enabled, each figure gets a 1–2 sentence plain-English note in a collapsed **In short** panel. Attribution appears once per figure area — in the rail, drawer, or lightbox — rather than on every card. Opt-in: requires both `OPENROUTER_API_KEY` and `ENABLE_EXPLANATIONS=true`; otherwise the app runs fully deterministic.
- **Full-screen lightbox.** Click any figure or table to open it at natural size. Rendered via a portal above the reading toolbar (`z-100`) so it covers the whole page.
- **Math via KaTeX.** arXiv's `<math>` TeX is extracted server-side and rendered client-side.
- **Clean citations, no bibliography jumps.** `#bib.*` links are resolved to the real source: arXiv ID → `arxiv.org/abs/…`, DOI → `doi.org/…`, otherwise a short-query Google Scholar search. The full bibliography entry shows as a tooltip; double-comma artifacts (`"Bender et al.,, 2021"`) are normalized.
- **Footnote cleanup.** arXiv HTML embeds full footnote text inside body paragraphs; the extractor strips it down to a superscript marker so the note doesn't duplicate in the text.
- **Panel merging.** Tables/figures split across multiple `<figure>` elements (container + panel) are merged into one card. Figure N and Table N are never conflated — papers number them independently.
- **Caching.** On Vercel, shared through Upstash Redis (24h TTL, versioned keys so extraction changes never serve stale payloads). Local dev uses an in-memory cache instead: Vercel-injected `KV_*` credentials are only honored on Vercel, so dev and prod never share a database. Keyed by arXiv ID, so `abs/`, `html/`, and `pdf/` links for the same paper share one entry.
- **Abuse protections.** Input validation, provider fetch size/type caps (5 MB), per-IP rate limiting (20 requests/minute via Upstash, when Redis is configured), and single-flight deduplication of concurrent requests for the same paper.
- **Sanitized paper HTML.** All text and table markup extracted from arXiv is allowlist-sanitized before it reaches the browser — no scripts, event handlers, `javascript:` URLs, or arbitrary styles.
- **Anonymous reading.** No sign-in required to read public papers; GitHub accounts add history, a durable library, and agent keys for BYOM publishing.

## How it works

### Pipeline

1. **Fetch.** The reader route resolves a canonical source/ID pair, and the API route (`src/app/api/fetch/route.ts`) server-side tries `https://arxiv.org/html/{id}`, then `https://ar5iv.arxiv.org/html/{id}` when arXiv has no HTML. ar5iv can redirect to the abstract page when it has no conversion, so responses must contain LaTeXML markup before they are accepted. Image URLs resolve against whichever provider served the page.
2. **Extract.** Cheerio parses title, authors, paragraphs, and figures (caption + image URL, or table HTML when the source has no image). Figure panels are merged by ID prefix; table HTML is compacted (LaTeXML `class`/`id` attributes dropped, `colspan`/layout styles kept). Paragraph and table HTML is then allowlist-sanitized (safe tags and URL schemes only), since arXiv markup derives from author-controlled LaTeX. Bibliography entries are scanned for arXiv IDs/DOIs to resolve citations. Math is replaced with `@@K{n}@@` placeholders and the raw TeX is collected for client-side KaTeX rendering.
3. **Map paragraphs → figures (regex).** A deterministic pattern matches `Figure N` / `Fig. N` / `Table N` (including ranges like `Figures 46–50`) and links them **kind-aware** — `Figure 6` and `Table 6` are distinct. This is the only mapping path: free, instant, and accurate for explicit citations.
4. **Explain figures (optional).** When both `OPENROUTER_API_KEY` and `ENABLE_EXPLANATIONS=true` are set, Meta Muse Ember via OpenRouter writes the **In short** notes — batched 8 figures per call, in parallel, from each caption plus up to three citing paragraphs. Failure-safe: if a batch fails, captions still render. The flag fails closed, so a deploy without it never calls the model.
5. **Trim + cache.** Paragraph plain text (server-only) is stripped from the response payload, then the paper is cached by arXiv ID — Upstash Redis when configured (24h TTL), otherwise in memory.

### Model usage

Meta Muse Ember (`meta/muse-ember`, 1M-token context) is reached through OpenRouter. It is a **reasoning model**: it spends most of its token budget on hidden reasoning before emitting content.

- The model is used for figure explanations only; extraction and paragraph→figure mapping are deterministic. (An LLM mapping alternative was measured against regex on a test paper and performed worse — 37 vs 43 mapped paragraphs — so it was removed.)
- An earlier full-paper reformatting prompt truncated mid-JSON ("Unterminated string") and was replaced by the deterministic extractor.
- Explanations use small batches (8 figures/call, `max_tokens: 8000`) so reasoning comfortably fits in budget. Tune these in `src/lib/paper.ts`.

## Changelog

See [CHANGELOG.md](CHANGELOG.md), or open `/changelog` in the app for the rendered version. Releases follow Semantic Versioning; the changelog is the canonical record and GitHub Releases carry the short release notes.

## Roadmap

See [ROADMAP.md](ROADMAP.md) for the plan covering ar5iv/PDF fallbacks, true PDF-only papers, dragged PDF uploads, accounts, and reading history.

## Quick start

```bash
npm install

# Optional: enable AI figure explanations
cp .env.example .env
# then set OPENROUTER_API_KEY=sk-or-... and ENABLE_EXPLANATIONS=true

npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and paste an arXiv link, e.g. `https://arxiv.org/abs/2203.02155`.

### Environment variables

All optional — without any of them the app runs fully deterministically with an in-memory cache.

| Variable | Purpose |
|---|---|
| `OPENROUTER_API_KEY` | Enables the Muse Ember figure explanations |
| `ENABLE_EXPLANATIONS` | Set to `true` (with `OPENROUTER_API_KEY`) to enable explanations; any other value disables them |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Injected by the Vercel Marketplace Upstash integration; ignored outside Vercel so local dev never shares the production database |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional: separate Upstash database for local dev (takes precedence over `KV_*` everywhere) |
| `STATS_TOKEN` | Bearer token that protects `GET /api/stats` |
| `PUBLISH_TOKENS` | Comma-separated bearer tokens for BYOM publishing; each is a publisher identity. Publishing is disabled when empty |
| `ADMIN_TOKEN` | Optional bearer token for `DELETE /api/handoff/<slug>` takedowns |
| `HANDOFF_TTL_SECONDS` | Optional BYOM handoff lifetime (default 6h; clamped 1h–24h) |

### BYOM handoff (beta)

Agents can publish a validated reader payload for a PDF-only arXiv paper without
server-side PDF parsing. `POST /api/publish` (bearer `PUBLISH_TOKENS`) sanitizes
the payload, refuses when deterministic HTML/ar5iv exists, checks title/authors
against the arXiv metadata API, and returns `/read/arxiv/<id>?h=<slug>`. Handoffs
live in Redis (or the in-memory fallback in dev) for `HANDOFF_TTL_SECONDS` and
never write `paper:*`. The handoff link is the **anonymous** path: no
account needed, expires in about six hours, and is aimed at quick sharing.
Publishing with an account-issued agent key also returns a `libraryUrl`
(`/read/arxiv/<id>?d=<slug>`) — an **owner-scoped, no-expiry** copy in the
publisher's durable library (M7a; see `docs/handoff-api.md`). Anonymous
publishers never get a library link. Figures may use `tableHtml` or `pdfPage`/`bbox`;
`imageUrl` is rejected in v1. `GET /api/handoff/<slug>` reads a handoff, and
`DELETE` requires the owning publisher or `ADMIN_TOKEN`. Figure explanations
work the same way: `POST /api/explanations` attaches glosses to a handoff in
place or creates an ephemeral overlay (`gloss:v1:<slug>`) returned as
`/read/arxiv/<id>?e=<slug>`, read back via `GET /api/gloss/<slug>` and merged
at render time without touching the deterministic cache. See
[`docs/handoff-api.md`](./docs/handoff-api.md).

### Using AI services to parse papers (BYOM)

When a paper has no arXiv HTML and no ar5iv conversion, Paper Reader does not
parse the PDF server-side. Instead, **your AI service reads the PDF with your
own quota** and publishes a validated payload; Paper Reader sanitizes it,
stores an ephemeral handoff (or a durable library copy with an agent key),
and renders it in the existing reader. The contract is the same on every
surface — three MCP tools:

- `paper_format` — always call first; returns the payload schema + example.
- `publish_paper` — posts the payload and returns `/read/arxiv/<id>?h=<slug>`
  (plus `?d=<slug>` when publishing with an account-issued agent key).
- `publish_explanations` — attaches figure glosses (`?e=<slug>`).

**Before you start (all surfaces):**

1. Create an agent key at `/account` (GitHub sign-in → **Create agent key**).
   Use it as `PAPER_READER_TOKEN`. The hosted deployment is
   `https://paper-reader-omega.vercel.app` by default.
2. Use a PDF-only arXiv paper as the test case, e.g.
   `arXiv:2612.06178` (*Wind2Damage*). Deterministic HTML papers should use
   the normal reader instead.
3. Ask the model to fetch the PDF and publish, e.g.:
   > Use Paper Reader to parse arXiv:2612.06178. Fetch the PDF, call
   > `paper_format` first, emit the full payload (verbatim captions, never
   > invent numbers; `pdfPage` = graphic page; equations as plain text if
   > unsure), then `publish_paper` and share the reader URL.

#### OpenCode (recommended) and Claude Desktop / Claude Code — local stdio

The npm tools package is [`paper-reader-mcp`](https://www.npmjs.com/package/paper-reader-mcp)
(independent SemVer — currently 0.3.x for the publish API v1 / handoff v1
contract with `publish_explanations`). Install without cloning this repo:

```bash
npx -y paper-reader-mcp install
```

This copies the bundled skill to `~/.opencode/skills/paper-reader/` and prints
the MCP block for `opencode.json`. To merge the entry into an existing config
file (validating it and preserving other keys) instead of copying by hand,
run `npx -y paper-reader-mcp install --opencode-path ./opencode.json`. Check
the installation with `npx -y paper-reader-mcp install --check`.

Then set the agent key and restart:

```bash
export PAPER_READER_TOKEN='your-agent-key'   # from /account
```

- **OpenCode:** restart after adding the MCP configuration. It reads PDFs
  natively and can rasterize pages (`scripts/crop-figures.mjs`), so
  `pdfPage`/`bbox` figure crops work best here.
- **Claude Desktop / Claude Code:** same binary, no OpenCode needed:
  ```bash
  npx -y paper-reader-mcp install --claude        # Desktop config + skill
  npx -y paper-reader-mcp install --claude-code   # ./.mcp.json + ./.claude/skills/paper-reader
  export PAPER_READER_TOKEN='your-agent-key'      # Desktop: set before installing (reads from config)
  ```
  Restart Claude afterwards.

The skill in `.opencode/skills/paper-reader/` (the source the npm package
bundles) uses native `read` for PDFs and falls back to page rasters. Local
`paper_format` asks where to save the payload JSON (default
`~/Documents/paper-reader/payloads/paper-reader-<arxivId>.json`) so expired
handoffs can be re-sent without re-extracting. `PAPER_READER_URL` overrides
the hosted deployment only for local development; local development from
source still works with `npm --prefix mcp run build`, then add the server as
in `mcp/README.md`.

#### Claude web — remote connector (no terminal)

Claude web has no local process, so Paper Reader hosts a remote MCP endpoint
with Supabase OAuth 2.1 instead of stdio:

1. Claude → Settings → Connectors → **Add custom connector** → paste
   `https://paper-reader-omega.vercel.app/api/mcp`.
2. Claude discovers the OAuth server via
   `/.well-known/oauth-protected-resource`, registers itself (DCR), and
   sends you to `/oauth/consent`. Sign in with GitHub if asked, then **Allow**.
   No publisher token pasted, no Anthropic API key.
3. In a chat, ask for the paper as above. Remote `paper_format` instructs an
   immediate `publish_paper` call — no file-save question.

Notes for Claude web:

- **PDF fetch.** Claude retrieves the PDF itself from
  `https://arxiv.org/pdf/<id>`. If arXiv rate-limits its fetcher, point it
  at the same PDF via Paper Reader's proxy:
  `https://paper-reader-omega.vercel.app/api/pdf/arxiv/<id>`. No manual
  PDF upload is needed.
- **Payload budget.** Hosted publish accepts up to **2MB**. For long papers,
  set `html: ""` for plain paragraphs (the server falls back to `text`)
  instead of duplicating text in both fields.
- **Figures.** Web has no shell to rasterize pages, so models usually omit
  `bbox` and figures render as full pages. `pdfPage` must name the page
  containing the **graphic itself** (title page = p1) — it can differ from
  the caption page when LaTeXML floats split them. Tables arrive as
  `tableHtml`.
- **Revoke.** Manage or revoke the connection anytime under **Connected
  apps** in `/account`.

#### ChatGPT Desktop — local stdio

Same stdio binary (desktop hosts run local MCP servers from the shared
Codex config), no remote host needed:

```bash
npx -y paper-reader-mcp install --chatgpt        # ~/.codex/config.toml (TOML merge)
export PAPER_READER_TOKEN='your-agent-key'
```

Restart ChatGPT Desktop. The desktop host has no skills directory to install
into, so also paste the bundled `skills/paper-reader/SKILL.md` into your
chat's instructions. ChatGPT **web** full read+write is
Business/Enterprise/Edu only (Pro is read/fetch-only); treat desktop as the
personal-plan path and web as workspace-admin only.

## Deployment

Deployed on Vercel (Hobby plan). `src/app/api/fetch/route.ts` exports `maxDuration = 60` (mirrored in `vercel.json`) so explanation batches fit on large papers.

1. Import the repository into Vercel.
2. Optional: **Storage → Marketplace → Upstash Redis** (free tier) to enable the shared cache; the integration injects `KV_REST_API_URL` / `KV_REST_API_TOKEN`.
3. Optional: set `OPENROUTER_API_KEY` + `ENABLE_EXPLANATIONS=true` for explanations; omit both to keep the deployment deterministic.

## Releases

Paper Reader uses [Semantic Versioning](https://semver.org/):

- **Major**: breaking changes to public URLs, user data, or supported workflows.
- **Minor**: backward-compatible features.
- **Patch**: fixes, performance, documentation, and dependency updates.

To cut a release:

1. Add the release’s changes to `CHANGELOG.md` under a new version heading with today’s date.
2. Bump the version in `package.json` and `package-lock.json`.
3. Run `npm test`, `npm run lint`, and `npm run build`.
4. Commit and push, then verify the production deployment.
5. Create and push an annotated tag: `git tag -a vX.Y.Z -m "Paper Reader vX.Y.Z"` and `git push origin vX.Y.Z`.
6. Publish a GitHub Release from that tag with concise highlights from the changelog.

The `/changelog` page reads `CHANGELOG.md` at build time; `npm test` checks that the newest released heading matches `package.json`.

## Analytics

- **Visitors** — Vercel Web Analytics (`@vercel/analytics`, mounted in `src/app/layout.tsx`). Enable it once in the Vercel dashboard under **Analytics**. Hobby includes 50,000 events/month with a 1-month window; custom events require Pro, so this covers page views/visitors/referrers only.
- **Paper loads** — Redis counters written by `/api/fetch` on production deployments only (previews and local dev are excluded): daily totals (`stats:loads:<date>`), per-paper totals (`stats:papers` hash), cache hit/miss totals, and an error count. Read them with:

```bash
curl -H "Authorization: Bearer $STATS_TOKEN" \
  "https://paper-reader-omega.vercel.app/api/stats?days=14"
```

The response includes `loadsByDay`, `totalLoads`, `cache.hitRate`, `errors`, and the 20 most-loaded papers.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm test` | Run the extraction and changelog test suites (Vitest) |
| `npm run test:watch` | Run Vitest in watch mode |

## Testing

`npm test` runs Vitest against pinned arXiv HTML fixtures in `test/fixtures/` (gzipped, no network access). The suite covers arXiv ID/source-route parsing, extraction (paragraphs, authors, figures, tables, math, citation links, footnote stripping), table HTML compaction, HTML sanitization (XSS regression cases for links, footnotes, and tables), regex figure mapping, and client payload trimming. To refresh a fixture, download the pinned arXiv HTML version and gzip it, then update any counts that changed intentionally.

## Tech stack

- **Next.js 16** (App Router) + TypeScript
- **Tailwind CSS v4**
- **Lexend / IBM Plex Sans** — reading and UI typefaces via `next/font`
- **Cheerio** — server-side HTML parsing
- **react-markdown** — server-rendered changelog
- **sanitize-html** — allowlist sanitization of extracted paper markup
- **KaTeX** — math rendering
- **Upstash Redis** — shared deployment cache (optional)
- **Upstash Ratelimit** — per-IP API rate limiting (optional)
- **Vercel Web Analytics** — visitor analytics
- **OpenRouter** (`meta/muse-ember`) — figure explanations (optional)

## Known limitations

- **Rate limiting is per-IP, without accounts.** `/api/fetch` is an unauthenticated proxy to arXiv (and to OpenRouter only when explanations are explicitly enabled). Requests are capped at 20/minute per IP through Upstash when Redis is configured; there is no per-user quota or authentication.
- **Papers without arXiv HTML or an ar5iv conversion** return an error in the deterministic reader. This happens with very new submissions and papers without usable TeX source. Use an AI service to parse them via BYOM (see “Using AI services to parse papers” above).
- **Tables render inline as HTML**, not as images — that's by design (there's often no image file in the source), but very wide tables scroll inside their card.
