<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Paper Reader — agent notes

Next.js 16 App Router + TypeScript + React 19, deployed on Vercel. Tailwind CSS v4, Lexend / IBM Plex Sans, KaTeX, Cheerio, sanitize-html, optional Upstash Redis and Supabase. Product overview: `README.md`. Design history: `ROADMAP.md`.

## Layout

- `src/app/`: routes — `read/[source]/[...id]/`, `account/`, `docs/agent-assist/`, `api/fetch`, `api/publish`, `api/explanations`, `api/mcp`, `api/pdf/arxiv/[id]/`, `api/library/`, etc.
- `src/lib/`: pipeline + auth. Key files: `paper.ts` (extract/sanitize/map), `sources.ts` / `source-loader.ts` (canonical sources), `types.ts` (`ReaderData` / `ReaderPayload`), `cache.ts` / `redis.ts`, `handoff*.ts`, `publish-core.ts`, `flags.ts`, `stats.ts`, `pdf-page-map.ts` / `pdf-document.ts`.
- `src/components/`: `ReaderView`, `ReaderBody`, `FigureSidebar` / `FigureLightbox`, `PdfPane`, header/footer components.
- `mcp/`: separate npm package `paper-reader-mcp` (independent SemVer, `dist/server.js`). Own build/test scripts. Skill source: `.opencode/skills/paper-reader/`.
- `test/`: Vitest, offline only (gzipped fixtures in `test/fixtures/`). `supabase/migrations/` for accounts/history/library. `docs/` for contracts and ops. `scripts/` for helpers (e.g. `generate-token.mjs`).

## Commands

```bash
npm run dev         # dev server
npm run build       # production build
npm run lint        # ESLint
npm test            # Vitest, offline
npm run test:watch  # Vitest watch

# from mcp/:
npm run build       # tsc + copy skill
npm test            # vitest against ../../vitest.config.ts
npm run typecheck   # tsc --noEmit
```

## Invariants — do not break

- Deterministic first: arXiv HTML → ar5iv → Agent Assist. Model output never outranks HTML.
- All paper HTML (arXiv or Agent Assist) is untrusted: validate shape, re-sanitize with `PARAGRAPH_SANITIZE` / `TABLE_SANITIZE` in `src/lib/paper.ts`, recompute `buildRegexFigureMap` server-side. No external `imageUrl` for Agent Assist figures — `tableHtml` or `pdfPage` / `bbox` only.
- Agent Assist writes only the ephemeral handoff namespace (`handoff:<slug>`), never `paper:*` in `src/lib/cache.ts`. Bump `CACHE_VERSION` on extraction changes.
- Canonical URLs only: `/read/arxiv/<id>` (plus `?h=` / `?d=` / `?e=` overlays). Centralize in `src/lib/sources.ts`.
- Page sync is text-derived (`src/lib/pdf-page-map.ts`), never model-supplied page numbers.
- Reading is anonymous and env-gated: no `OPENROUTER_API_KEY` + `ENABLE_EXPLANATIONS=true` → fully deterministic; no `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` → anonymous-only. Anonymous reading must survive every flag off.
- Never log payloads, PDFs, capability slugs, or tokens. Errors only (`docs/operations.md`).

## Conventions

- Path alias `@/*` → `src/*`. Strict TypeScript.
- Server/client split: pipeline and secrets in `src/lib/` server modules; `ReaderView` / `PdfPane` etc. are client components. Check CSP in `next.config.ts` before adding hosts or workers (PDF.js worker needs `blob:` + `wasm-unsafe-eval`).
- Typed errors (`NO_HTML_OR_PDF`, `BYOM_INVALID_PAYLOAD`, etc.) — keep responses backward-compatible.
- Keep `vercel.json` `maxDuration` in sync with route exports (`api/fetch` 60s, `api/pdf` 30s).
- Update the matching doc in the same PR: `docs/agent-assist.md` (contract), `docs/agent-assist-setup.md` (setup, also rendered at `/docs/agent-assist/setup`), `docs/handoff-api.md` (routes), `docs/operations.md` (flags/ops).

## Verify

```bash
npm test && npm run lint && npm run build
```

Tests are offline by design — no network arXiv calls. `test/changelog.test.ts` pins newest `CHANGELOG.md` heading to `package.json`.

## Git

Light trunk-based workflow. `main` is always deployable and deploys on push.

- Branch for anything over ~1 hour or risky: `feature/<short-name>`, `fix/<short-name>`. Keep branches short-lived; delete on merge.
- Open a PR into `main`. Use the Vercel preview URL to smoke-test `/` + `/read/arxiv/1706.03762` before merging.
- Never push these directly to `main`: `supabase/migrations/`, `mcp/` contract changes, auth/OAuth changes, `src/lib/paper.ts` extraction changes.
- Protect `main` on GitHub: require PR, block direct push, require checks once CI exists.
- Commit titles: imperative, e.g. `Fix hosted MCP body forwarding after OAuth — release 0.10.1`. One logical change per commit. Keep `CHANGELOG.md`, docs, and version bumps in the same commit as the code.
- Never commit `.env*` (except `.env.example`), `.vercel/`, `mcp/dist/`. Server tokens stay server-only.

## Release

SemVer. While `0.x`, breaking user-facing changes may ship as minor (`CHANGELOG.md:1-8`).

1. Move `## [Unreleased]` entries under a new `## [X.Y.Z] - YYYY-MM-DD` heading in `CHANGELOG.md`.
2. Bump version in `package.json` + `package-lock.json`.
3. Run the Verify checks. Commit, push to `main` (or merge via PR), verify Vercel production deploy.
4. Tag: `git tag -a vX.Y.Z -m "Paper Reader vX.Y.Z"` && `git push origin vX.Y.Z`.
5. Create a GitHub Release from the tag with highlights from the changelog.
6. `mcp/package.json` versions independently — bump it separately (and its changelog entries in `mcp/README.md` / `CHANGELOG.md` if applicable) when the MCP tools/contract change.

## Deploy

- Vercel auto-deploys `main` (`vercel.json`: `npm run build`, `.next` output). Previews are branch-scoped; production stats only fire on production.
- Env/flag changes require a redeploy — `NEXT_PUBLIC_*` is build-time. Variables: see `.env.example`.
- Rollback: Vercel → Deployments → Promote previous build. No DB rollback — migrations are additive only; older builds ignore new tables safely.
- Incident shortcuts (`docs/operations.md`): `ENABLE_BYOM_INGEST=false` kills Agent Assist writes; `NEXT_PUBLIC_ENABLE_PDF_PANE=false` kills the PDF pane. Both must leave anonymous reading working.
- Takedown: `DELETE /api/handoff/<slug>` or `DELETE /api/library/<slug>` (publisher or admin token).
