# Operations runbook (M9)

## Feature flags

All paths are on by default. Set a flag to `false` in Vercel → Environment
Variables and **redeploy** (client-visible flags are baked at build time).

| Flag | Effect when `false` | Path it protects |
|---|---|---|
| `ENABLE_BYOM_INGEST` | `/api/publish` + `/api/explanations` return `503 PUBLISH_DISABLED` | Agent Assist ingest (publish, “In short” notes, library writes). The env var keeps its legacy name. |
| `NEXT_PUBLIC_ENABLE_PDF_PANE` | PDF button + pane hidden | M5 PDF pane + lightbox |
| `ENABLE_UPLOADS` | reserved for M7 | Private uploads |
| `ENABLE_SERVER_PDF` | reserved for M8 | Server-side PDF fallback |

Anonymous reading (`/`, `/read/arxiv/<id>`) never depends on these flags.

## Incident response

- **Stop Agent Assist writes** (bad payload, abuse): set
  `ENABLE_BYOM_INGEST=false`, redeploy. Reading, handoffs, library, and
  “In short” notes already written keep working until they expire. Check
  `/api/stats` (`byom.publishFail`, `sanitizeRejections`) to confirm the
  failure mode. Stats keys keep their legacy `byom` names.
- **Stop the PDF pane** (worker breakage): set
  `NEXT_PUBLIC_ENABLE_PDF_PANE=false`, redeploy. Text + figures unaffected.
- **Take down one paper:** `DELETE /api/handoff/<slug>` or
  `DELETE /api/library/<slug>` (publisher or admin token). For durable
  entries, owner delete purges the entry and retires its shared links.
- **Supplier outage (Supabase):** app degrades to anonymous-only automatically
  (history/token calls fail soft; reading never blocks).

## Rollback drill

1. Note the running commit in Vercel (Deployments → Production).
2. Roll back: Vercel → Deployments → previous production build → **Promote**.
   Alternatively `vercel rollback` (requires the project to be linked).
3. Verify `/` + `/read/arxiv/1706.03762` render, then re-promote the newer
   build when the cause is understood. There is no DB rollback: migrations
   are additive (`history`/`api_tokens`/`byom_entries` additions), so an
   older build ignores the new tables safely.

## Retention & takedown

- **Deterministic cache:** 24h TTL (`src/lib/cache.ts`), versioned keys.
- **Handoffs + “In short” note overlays:** `HANDOFF_TTL_SECONDS` (default 6h).
- **Durable library (`byom_entries`):** pinned until the owner deletes the
  entry or the account.
- **History/tokens:** pinned until removed, cleared, or account deletion.
- **Uploads (M7, reserved):** later — pinned until deleted or 30 days
  of owner inactivity (ROADMAP § M7).

## Privacy posture

- Server logs carry **errors only** (`span/Supabase/storage`) — never payload
  bodies, capability slugs in URLs beyond the API path, or PDF bytes
  (verify with `grep -rn "console\\." src/app src/lib` and the stats/anonymity
  tests).
- Agent Assist payloads, “In short” note overlays, and uploads are user content: no training,
  retention bounded by the table above, deletion cascades (history, tokens,
  library entries) on account delete.
- `/api/stats` requires `STATS_TOKEN` (Bearer) — never in query strings.
- Capability URLs (`?h=`, `?e=`, `?d=`) are high-entropy secrets: `no-store`
  + `noindex`, `Referrer-Policy: no-referrer`, and stripped from outbound
  links/logs (see `docs/handoff-api.md`).
