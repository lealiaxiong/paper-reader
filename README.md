# Paper Reader

An arXiv reader tuned for human reading: a 650px text column with the paper's figures in a rail beside it, the pair centered together on wide screens. Figures stay next to the paragraphs that cite them — no more hunting through pages to find the chart a paragraph is talking about.

Paste any arXiv link. The paper renders at reading width; as you scroll, the figure cited by the visible paragraph surfaces in the figure rail at 1280px and above, or in a bottom drawer below that. Each paper has a canonical URL (`/read/arxiv/2401.12345`), so reloads, bookmarks, and shared links reopen the same paper. When figure notes are enabled — or supplied by your own agent through Agent Assist — each figure also gets a collapsed plain-English **In short** note.

## Quick start

```bash
npm install

# Optional: enable server-written figure notes
cp .env.example .env
# then set OPENROUTER_API_KEY=sk-or-... and ENABLE_EXPLANATIONS=true

npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and paste an arXiv link, e.g. `https://arxiv.org/abs/2203.02155`.

## Agent Assist

Agent Assist is model work done by **your own AI agent**, using your own quota instead of the deploy owner's API key. It has two use cases:

1. **PDF-only papers.** When a paper has no arXiv HTML and no ar5iv conversion, your agent reads the PDF and publishes a validated payload. Paper Reader sanitizes it, hands it off briefly (or stores a durable library copy with an agent key), and renders it in the existing reader.
2. **“In short” figure notes.** Your agent writes plain-English notes for a paper's figures and tables — including papers Paper Reader already parsed deterministically. The notes appear in the existing **In short** panels; the paper, its paragraphs, and its figure map stay deterministic.

The contract is four MCP tools:

- `paper_format` — always call first; returns the payload schema + example.
- `find_library_paper` — checks whether the signed-in account already has a durable `?d=` copy for an arXiv ID.
- `publish_paper` — posts the payload and returns `/read/arxiv/<id>?h=<slug>` (plus `?d=<slug>` with an account-issued agent key).
- `publish_explanations` — adds “In short” figure notes, either as an `?e=` overlay or in place on an Agent Assist `?h=`/`?d=` link.

Install the tools package, create an agent key at `/account`, and export it as `PAPER_READER_TOKEN`:

```bash
npx -y paper-reader-mcp install
export PAPER_READER_TOKEN='your-agent-key'
```

See the [Agent Assist overview](https://paper-reader-omega.vercel.app/docs/agent-assist) and [setup guide](https://paper-reader-omega.vercel.app/docs/agent-assist/setup), or read the [repo setup notes](docs/agent-assist-setup.md) and [contract](docs/agent-assist.md).

## Features

- **Reading view.** A 650px column in Lexend at 18px/1.7, with IBM Plex Sans for interface chrome, a light/dark theme that follows the OS, and canonical `/read/arxiv/<id>` URLs that survive reloads, bookmarks, and sharing. The header keeps the title and arXiv ID visible, with an **Open another** popover.
- **Figure rail and drawer.** At 1280px and above, the reading column and figure rail are centered as one group; the centered paragraph activates its cited figures. Below that, the same figures live in a bottom drawer. Multi-figure paragraphs get a carousel, paragraphs that cite figures get an accent rule, and any figure or table opens in a full-screen lightbox.
- **“In short” figure notes.** Each figure can carry a 1–2 sentence plain-English note in a collapsed panel. Notes come from the optional server model or from your own agent through Agent Assist; attribution appears once per figure area, not on every card.
- **PDF support.** ar5iv is tried when arXiv has no HTML. An in-app PDF pane docks the original PDF beside the text, follows the mapped page while scrolling, and offers paging and a full-screen view. Page mapping is derived deterministically from paragraph text — never from model-supplied page numbers. PDF-only papers can be read through Agent Assist.
- **Clean paper text.** KaTeX renders extracted math. Citations resolve to arXiv, DOI, or Google Scholar instead of jumping to a bibliography stub, with the full entry in a tooltip. Footnotes are stripped to a marker, split figure/table panels are merged, and all extracted HTML is allowlist-sanitized.
- **Fast and safe.** Papers cache in Upstash Redis on Vercel (24h TTL, versioned keys) or in memory locally. Provider fetches are size- and type-capped, concurrent requests for the same paper are deduplicated, and per-IP rate limiting applies when Redis is configured.
- **Accounts, optional.** Reading needs no sign-in. GitHub accounts add history, a durable library, and agent keys for Agent Assist publishing.

## How it works

### Pipeline

1. **Fetch.** The reader route resolves a canonical source/ID pair, and the API route (`src/app/api/fetch/route.ts`) tries `https://arxiv.org/html/{id}`, then `https://ar5iv.arxiv.org/html/{id}` when arXiv has no HTML. ar5iv can redirect to the abstract page when it has no conversion, so responses must contain LaTeXML markup before they are accepted. Image URLs resolve against whichever provider served the page.
2. **Extract.** Cheerio parses title, authors, paragraphs, and figures (caption + image URL, or table HTML when the source has no image). Figure panels are merged by ID prefix; table HTML is compacted (LaTeXML `class`/`id` attributes dropped, `colspan`/layout styles kept). Paragraph and table HTML is then allowlist-sanitized (safe tags and URL schemes only), since arXiv markup derives from author-controlled LaTeX. Bibliography entries are scanned for arXiv IDs/DOIs to resolve citations. Math is replaced with `@@K{n}@@` placeholders and the raw TeX is collected for client-side KaTeX rendering.
3. **Map paragraphs → figures (regex).** A deterministic pattern matches `Figure N` / `Fig. N` / `Table N` (including ranges like `Figures 46–50`) and links them **kind-aware** — `Figure 6` and `Table 6` are distinct. This is the only mapping path: free, instant, and accurate for explicit citations.
4. **Add “In short” notes (optional).** Notes can come from the optional server model (Meta Muse Ember via OpenRouter, when both `OPENROUTER_API_KEY` and `ENABLE_EXPLANATIONS=true` are set) or from your own agent through Agent Assist. Server notes are written in small batches from each caption plus up to three citing paragraphs, and fail safe: if a batch fails, captions still render. The flag fails closed, so a deploy without it never calls the model.
5. **Trim + cache.** Paragraph plain text (server-only) is stripped from the response payload, then the paper is cached by arXiv ID — Upstash Redis when configured (24h TTL), otherwise in memory.

## Configuration

All environment variables are optional. Without any of them the app runs fully deterministically with an in-memory cache.

| Variable | Purpose |
|---|---|
| `OPENROUTER_API_KEY` | Enables the optional server-written figure notes (Muse Ember via OpenRouter) |
| `ENABLE_EXPLANATIONS` | Set to `true` (with `OPENROUTER_API_KEY`) to enable server-written notes; any other value disables them |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Injected by the Vercel Marketplace Upstash integration; ignored outside Vercel so local dev never shares the production database |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional: separate Upstash database for local dev (takes precedence over `KV_*` everywhere) |
| `STATS_TOKEN` | Bearer token that protects `GET /api/stats` |
| `PUBLISH_TOKENS` | Comma-separated bearer tokens for Agent Assist publishing; each is a publisher identity. Publishing is disabled when empty |
| `ADMIN_TOKEN` | Optional bearer token for `DELETE /api/handoff/<slug>` takedowns |
| `HANDOFF_TTL_SECONDS` | Optional Agent Assist handoff lifetime (default 6h; clamped 1h–24h) |

### Agent Assist API (beta)

Agents publish validated payloads to `POST /api/publish` (bearer `PUBLISH_TOKENS`). The server sanitizes them, refuses when deterministic HTML/ar5iv exists, verifies title/authors against arXiv, and returns `/read/arxiv/<id>?h=<slug>`; account-issued agent keys also get a durable `?d=` library link. Handoffs live for `HANDOFF_TTL_SECONDS` and never write `paper:*`. `POST /api/explanations` adds or updates “In short” notes—in place for `?h=`/`?d=` links, or as an `?e=` overlay. See [`docs/handoff-api.md`](./docs/handoff-api.md).

## Deployment

Deployed on Vercel (Hobby plan). `src/app/api/fetch/route.ts` exports `maxDuration = 60` (mirrored in `vercel.json`) so note batches fit on large papers.

1. Import the repository into Vercel.
2. Optional: **Storage → Marketplace → Upstash Redis** (free tier) to enable the shared cache; the integration injects `KV_REST_API_URL` / `KV_REST_API_TOKEN`.
3. Optional: set `OPENROUTER_API_KEY` + `ENABLE_EXPLANATIONS=true` for server-written notes; omit both to keep the deployment deterministic.

### Analytics

- **Visitors** — Vercel Web Analytics (`@vercel/analytics`, mounted in `src/app/layout.tsx`). Enable it once in the Vercel dashboard under **Analytics**. Hobby includes 50,000 events/month with a 1-month window; custom events require Pro, so this covers page views/visitors/referrers only.
- **Paper loads** — Redis counters written by `/api/fetch` on production deployments only (previews and local dev are excluded): daily totals (`stats:loads:<date>`), per-paper totals (`stats:papers` hash), cache hit/miss totals, and an error count. Read them with:

```bash
curl -H "Authorization: Bearer $STATS_TOKEN" \
  "https://paper-reader-omega.vercel.app/api/stats?days=14"
```

The response includes `loadsByDay`, `totalLoads`, `cache.hitRate`, `errors`, and the 20 most-loaded papers.

## Development

### Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm test` | Run the extraction and changelog test suites (Vitest) |
| `npm run test:watch` | Run Vitest in watch mode |

### Testing

`npm test` runs Vitest against pinned arXiv HTML fixtures in `test/fixtures/` (gzipped, no network access). The suite covers arXiv ID/source-route parsing, extraction (paragraphs, authors, figures, tables, math, citation links, footnote stripping), table HTML compaction, HTML sanitization (XSS regression cases for links, footnotes, and tables), regex figure mapping, and client payload trimming. To refresh a fixture, download the pinned arXiv HTML version and gzip it, then update any counts that changed intentionally.

### Releases

Paper Reader follows [Semantic Versioning](https://semver.org/). While the project is in `0.x`, breaking user-facing changes may ship in a minor release. To cut a release:

1. Add the release's changes to `CHANGELOG.md` under a new version heading with today's date.
2. Bump the version in `package.json` and `package-lock.json`.
3. Run `npm test`, `npm run lint`, and `npm run build`.
4. Commit and push, then verify the production deployment.
5. Create and push an annotated tag: `git tag -a vX.Y.Z -m "Paper Reader vX.Y.Z"` and `git push origin vX.Y.Z`.
6. Publish a GitHub Release from that tag with concise highlights from the changelog.

The `/changelog` page reads `CHANGELOG.md` at build time; `npm test` checks that the newest released heading matches `package.json`.

## Documentation

- [Docs index](docs/README.md)
- [Changelog](CHANGELOG.md)
- [Roadmap](ROADMAP.md)
- [Agent Assist contract](docs/agent-assist.md)
- [Agent Assist setup](docs/agent-assist-setup.md)
- [Handoff API](docs/handoff-api.md)
- [Operations runbook](docs/operations.md)
- [MCP tools package](mcp/README.md)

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
- **OpenRouter** (`meta/muse-ember`) — optional server-written figure notes

## Known limitations

- **Rate limiting is per-IP, without accounts.** `/api/fetch` is an unauthenticated proxy to arXiv (and to OpenRouter only when server-written notes are explicitly enabled). Requests are capped at 20/minute per IP through Upstash when Redis is configured; there is no per-user quota or authentication.
- **Papers without arXiv HTML or an ar5iv conversion** return an error in the deterministic reader. Use Agent Assist to parse them (see “Agent Assist” above).
- **Tables render inline as HTML**, not as images — that's by design (there's often no image file in the source), but very wide tables scroll inside their card.
