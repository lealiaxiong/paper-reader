# Changelog

All notable changes to Paper Reader are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
While the project is in `0.x`, breaking user-facing changes may ship in a minor
release.

## [0.15.0] - 2026-12-19

### Added

- Figures and tables in the desktop sidebar and mobile drawer now show where
  the text cites them. A single mention gets a "Go to text" button; multiple
  mentions expand into a reading-order list with the section name and a short
  snippet around the mention. Jumping centers and focuses the paragraph,
  closes the mobile sheet first, and keeps the jumped-from figure selected in
  that paragraph's carousel when it cites more than one figure. Figures with
  no mention say "Not cited in the text".
- On desktop, scrolling the figure list by hand pauses its scroll-sync with
  the paper and shows a "Follow text" button to resume; jumping from a
  citation resumes following automatically.

## [0.14.1] - 2026-12-17

### Fixed

- On desktop, the paper column now leaves a rail for the fixed table of
  contents, so the two no longer overlap — most visibly with the PDF pane open,
  but also at 1280–1400px widths without it. The rail narrows when the TOC is
  collapsed, and the reader can now use up to 1720px, so the three-pane layout
  keeps its intended column widths on large screens instead of squeezing them.

## [0.14.0] - 2026-12-12

### Changed

- Mobile landing/fallback header: the URL form now gets its own row below the
  brand and account/theme controls, so the input is no longer squeezed to
  ~100px. The header only sticks at `sm` and up.
- Reader toolbar on phones: PDF, library save/delete, account, and theme now
  live in a single "More actions" menu. Contents and Open stay in the bar, so
  the paper title keeps its space even on library pages with the PDF pane.
- The fixed figure drawer now pads the page below the footer, so the footer
  links are no longer covered on mobile.
- The mobile figure sheet is one vertical list instead of a horizontal strip
  with per-card vertical scrolling, so a swipe always does one thing. Captions
  are no longer clamped at four lines.
- The collapsed drawer bar now shows a 40px preview of the current figure with
  its label and number on two lines, instead of a caption truncated to a dozen
  characters.

### Fixed

- Scrolling the open figure sheet no longer fights the carousel: the sheet
  repositions only on open, paragraph change, or an arrow press, and the bar
  label, counter, and sheet stay on the same figure.
- The expanded figure sheet now locks the page behind it. A stray swipe can no
  longer scroll the paper and swap the open figure mid-gesture.
- The figure sheet is capped below the sticky header, so it no longer slides
  over the reading toolbar (and the URL controls) when a figure is tall.
- The expanded figure sheet has a close button, and Escape returns focus to the
  bar.
- The drawer's expand control is now a proper 16px chevron in a 28px target
  with padding from the right edge, instead of a 10px glyph flush against it.
- The sheet header now reports "2 figures" when a paragraph cites several,
  instead of a "1 / 2" counter that implied a carousel.

## [0.13.1] - 2026-12-08

### Changed

- The reader toolbar's "New paper" button is now **Open**, with a link icon, an
  "Open a paper" accessible name, and a ⌘K / Ctrl+K shortcut. It matches the
  landing page's **Open** action instead of implying you can create a paper.
- Landing copy no longer points at the input ("above") or quotes a 650px
  column, and it describes the figure rail without assuming a desktop layout.
- Agent Assist moved out of the landing page's Examples footnote and into the
  site footer, which now links the Agent Assist docs and marks GitHub as
  opening in a new tab. The package version left the footer; `/changelog`
  already shows the current release.

## [0.13.0] - 2026-12-08

### Added

- Section anchors for the reader table of contents: deterministic papers
  derive sections from LaTeXML headings, Agent Assist payloads may carry
  optional `sections`, and the reader shows a floating Contents rail with
  scroll-spy (plus a Contents menu on smaller screens). Section headings are
  now rendered in the reading column.

## [0.12.2] - 2026-12-07

### Fixed

- History recents picked from the landing-page header now navigate directly,
  like the reader toolbar version.

## [0.12.1] - 2026-12-07

### Fixed

- History recents in the URL bar now open on the first click, preserve the
  `?d=`/`?h=` library or handoff link, and render deleted papers as
  non-clickable **Deleted** rows.

## [0.12.0] - 2026-12-07

### Added

- Agent Assist citation parity: publish payloads may include a `bibliography`
  list, paragraph citations use `@@R{r1}@@` markers, and the reader resolves
  them to external citation links while rendering a References section.

## [0.11.1] - 2026-12-06

### Changed

- Agent Assist papers with “In short” notes now show a “Notes by …” pill at
  the top of the Figures column, next to the figure list, naming the notes’
  author. The top “Parsed by” pill now opens a details popover instead of
  packing lifecycle details into its tooltip.

## [0.11.0] - 2026-12-06

### Added

- `publish_explanations` now accepts a durable `?d=` library URL and updates
  the owned library copy in place, so Claude web can add “In short” notes to a
  saved paper without republishing it.
- Added a `find_library_paper` MCP tool that checks the signed-in account’s
  durable library by arXiv ID before parsing a PDF or adding notes, returning
  the existing `?d=` link when one is already saved.

## [0.10.4] - 2026-12-06

### Changed

- Renamed the BYOM feature to **Agent Assist** across user-facing docs and
  in-app guides. Agent Assist covers two use cases: PDF-only papers and
  “In short” figure notes. Wire values, env vars, and storage keys keep their
  legacy `byom`/`gloss` identifiers; `/docs/pdf-only` redirects to the new
  `/docs/agent-assist` guide.

### Fixed

- Deleting an Agent Assist paper from the library no longer leaves a dead
  link in reading history. The history entry stays for the record, is marked
  **Deleted**, and is no longer clickable.

## [0.10.3] - 2026-12-06

### Fixed

- `paper_format` now requires `pdfPage` to name the page containing the
  graphic itself (title page = p1), which can differ from the caption page
  when floats split them. Local and remote variants both carry the rule.
- Documentation: README gains an end-to-end “Using AI services to parse
  papers” guide (OpenCode, Claude Desktop/Code, Claude web, ChatGPT
  Desktop) and `docs/agent-assist.md` reflects shipped M10c
  discovery.

## [0.10.2] - 2026-12-05

### Fixed

- Hosted `paper_format` no longer asks for a local file location on remote
  connectors: the hosted MCP now serves a remote variant that instructs an
  immediate `publish_paper` call, while stdio/OpenCode keep the local
  file-save flow.
- Hosted MCP payload limit raised from 128KB to 2MB (matching ingest), so
  full papers with text+html duplicated fit. `paper_format` now documents
  the 2MB budget and the `html: ""` fallback for plain paragraphs.

## [0.10.1] - 2026-12-05

### Fixed

- Hosted MCP now succeeds after authorization: the already-read request body
  is forwarded to the MCP transport in a fresh `Request` instead of the
  consumed one, so `initialize` and `tools/list` no longer fail with
  `400 Parse error`. Claude web connectors can now complete the
  connect → `paper_format` → `publish_paper` flow after OAuth consent.

## [0.10.0] - 2026-12-05

### Added

- Claude web OAuth discovery (M10c): RFC 9728 protected-resource metadata at
  `/.well-known/oauth-protected-resource` (root and path forms),
  `WWW-Authenticate` challenges on `POST /api/mcp` 401s, and a consent page
  at `/oauth/consent` backed by Supabase OAuth 2.1, with GitHub sign-in and a
  validated return to consent. The MCP document advertises the Supabase
  issuer (`…/auth/v1`) so standard MCP clients complete DCR + PKCE without
  a publisher token or provider API key. Phase 0 verified: Claude fetches
  the arXiv PDF with no manual upload.
- Consent redirect allowlist: the consent page only authorizes redirect
  URIs on allowed hosts (default `claude.ai`/`claude.com`, overridable via
  `NEXT_PUBLIC_OAUTH_ALLOWED_REDIRECT_HOSTS`; loopback always allowed) and
  blocks unrecognized hosts before any grant is issued.
- **Connected apps** in `/account`: OAuth grants listed via `listGrants`
  and revoked via `revokeGrant`, so users can cut off a connected app at any
  time.
- Account-issued `pr_` agent keys are now accepted on `POST /api/mcp` as a
  fallback alongside Supabase JWTs and session cookies; operator
  `PUBLISH_TOKENS` remain rejected.

## [0.9.0] - 2026-12-01

### Added

- Claude / ChatGPT adapters (M10): `paper-reader-mcp install --claude` /
  `--claude-code` / `--chatgpt` wire local stdio servers into each desktop
  host (JSON merges for Claude, TOML merge for ChatGPT, shared skill copy),
  and a hosted remote connector at `POST /api/mcp` — stateless Streamable
  HTTP authenticated by Supabase session/OAuth, running the same ingest
  core as `POST /api/publish` (no long-lived token forwarded for remote
  callers). Tool descriptions now carry the BYOM workflow ("always call
  `paper_format` first") so a bare connector mount is self-instructing.

## [0.8.0] - 2026-11-30

### Added

- Hardening (M9): provider-mix stats (`arxiv-html` vs `ar5iv` in
  `/api/stats`), per-publisher daily publish quotas (200/day), and feature
  flags that can disable BYOM ingest or the PDF pane without taking the app
  down. Anonymous reading is never flagged.

## [0.7.1] - 2026-11-30

### Changed

- Reading toolbar groups paper actions (Show PDF, Save/Saved/Delete) apart
  from app chrome (New paper, Account, Theme); Save is offered only to
  signed-in readers (anonymous users see "Sign in to save"), and owners see
  a Saved state instead of a redundant Save button.
- History rows now show a ✓ when the paper lives in your library (as opposed
  to a merely-read bookmark).

## [0.7.0] - 2026-11-30

### Added

- Durable BYOM library for arXiv PDF-only papers: publishing with an
  account-issued agent key also saves an owner-scoped copy (no TTL) in
  `/account/library`, addressed by an unlisted `?d=` link. Recipients can
  fork shared snapshots into their own library with parser attribution
  ("Parsed by AI (<model>)"); owner delete immediately retires shared links
  while forks keep their own copies. History deep-links now resolve through
  the library first, then the ephemeral `?h=` handoff.
- Sign-in with GitHub (OAuth) at `/account`; header sign-in/account CTAs and
  a "New paper" nav button; a docked "Show PDF" column with a full-screen
  Zoom/Fit lightbox for small portrait print.

### Fixed

- History links for BYOM reads no longer dead-end at the deterministic
  route; records store the handoff slug and resolve durable library links
  first.

## [0.6.0] - 2026-11-30

### Added

- Accounts (Supabase Auth + Postgres, env-gated): GitHub OAuth sign-in at
  `/account`, auto-recorded reading history (`/account/history`, CSV export,
  recent papers in the URL bar), per-user revocable agent keys accepted
  alongside `PUBLISH_TOKENS`, and account deletion with data export.
  Anonymous reading is unchanged without Supabase env vars.

## [0.5.0] - 2026-11-29

### Added

- In-app PDF pane (closed by default): a "Show PDF" toggle docks the original
  PDF as a third column beside the text and figure rail on wide screens
  (full-screen sheet below), with reader→PDF follow sync at page granularity,
  a detachable **Follow** toggle, prev/next paging, and an "Open original PDF"
  action. Page mapping is derived deterministically from paragraph text —
  never from model-supplied page numbers — reusing the streamed `/api/pdf`
  proxy and shared PDF.js loading.
- Full-screen PDF lightbox: click a pane page to expand it, with a Zoom/Fit
  toggle (scrollable true-size view) for small portrait print.

### Changed

- Overlays credit the notes as “In short” figure summaries provided by the
  writing model (named in the top pill when the agent supplies it); the
  duplicate rail caption is removed on gloss papers. The header button is
  now "New paper"; BYOM gloss updates no longer relabel the paper's model.

## [0.4.0] - 2026-11-29

### Added

- BYOM figure explanations: `POST /api/explanations` + `GET /api/gloss/<slug>`
  store ephemeral glosses (`gloss:v1` overlay for deterministic papers, in-place
  updates for BYOM handoffs), merged at render time via `/read/arxiv/<id>?e=<slug>`
  with overlay-wins precedence, a `localStorage` mirror keyed by arXiv ID, and
  "provided by your model" attribution (including the "Your model" header pill).
  The `publish_explanations` MCP tool (tools 0.3.0) exposes it to agents.
- Multi-panel figures: every `<img>`/`<object>` panel of a logical figure is
  kept (`imageUrls`) and rendered side by side.

### Fixed

- Multi-panel figures now honor the LaTeXML layout: panels separated by a
  `.ltx_flex_break` render stacked top/bottom (Attention Figures 4/5) instead
  of side by side, while break-free panels (Figure 2) stay one row.
  The paper cache is bumped to `v5` so stale left-half-only payloads are dropped.

## [0.3.1] - 2026-11-28

### Fixed

- Mobile figure drawer: the bottom sheet is now capped to the viewport,
  cards are top-aligned with per-card vertical scrolling, and the drawer
  uses a compact card (smaller media, caption clamped to 4 lines with the
  full text in the lightbox), so a tall figure or long caption can no
  longer push the sheet past the screen and hide neighboring figures.

## [0.3.0] - 2026-11-27

**BYOM = Bring Your Own Model.** Instead of Paper Reader paying for model
inference on its server, the reader’s own AI agent reads a PDF-only arXiv
paper with the user’s quota and sends a validated JSON payload to Paper Reader,
which stores it briefly as an ephemeral handoff and renders it in the
existing reader.

### Added

- BYOM figure rendering: a streamed `/api/pdf/arxiv/<id>` proxy feeds PDF.js,
  which crops `pdfPage`/`bbox` figures from the public arXiv PDF client-side
  (full-page fallback when the box is missing or invalid). No PDF bytes are
  stored.
- BYOM observability: publish success/failure, sanitization rejection, and
  handoff hit/expiry counters are recorded on production and exposed through
  `/api/stats` as `byom`.
- Public `/docs/pdf-only` guide with the hosted deployment URL, prerequisites,
  the OpenCode skill/MCP setup, and appendices for the API and running locally.

### Changed

- The content security policy now allows the PDF.js worker (`worker-src`) and
  WASM decoders (`wasm-unsafe-eval`) needed for in-browser PDF rendering.
- Publishing is beta-gated by operator-issued `PUBLISH_TOKENS`; there is no
  self-serve signup in this version.

## [0.2.0] - 2026-11-21

### Added

- ar5iv fallback for papers without an arXiv HTML version, including
  provider-aware image URLs, title cleanup, and no-content detection.
- Public `/changelog` page rendered from this file, with versioned footer links
  on the landing and changelog pages.

### Changed

- ar5iv image hosts are allowed by the content security policy.
- Documented Semantic Versioning and the release process.

### Removed

- Drag-and-drop URL loading; the header form and example links remain.

## [0.1.0] - 2026-11-21

### Added

- Focused 650px reading column with a scroll-synced figure rail on wide screens
  and a persistent figure drawer on smaller screens.
- Canonical `/read/arxiv/{id}` routes, source-aware API contracts, and invalid
  route handling.
- Figure and table extraction, panel merging, carousel navigation, and a
  full-screen lightbox.
- KaTeX-rendered math, resolved citation links, and cleaned inline footnotes.
- Optional plain-English figure explanations through Muse Ember, disabled
  unless explicitly configured.
- Landing page with reader preview and example papers.
- Shared Upstash Redis caching, usage stats, rate limiting, and single-flight
  request deduplication.
- Fixture-based extraction tests with sanitization and XSS regression coverage.

### Changed

- Replaced LLM-based paragraph-to-figure mapping with deterministic regex
  mapping.
- Adopted the warm editorial design with Lexend reading text and IBM Plex Sans
  interface text.
- Moved deployments to Vercel with a 60-second API route budget.

### Fixed

- Figure carousel state resets without effect-driven state updates.
- Local development no longer shares the production Redis database.
- Clearer errors for papers without an arXiv HTML version.

### Security

- Allowlist-sanitized paragraphs and table HTML.
- Fail-closed figure explanations and per-IP API throttling.

## Versioning

- **Major** versions introduce breaking changes to public URLs, user data, or
  supported workflows.
- **Minor** versions add backward-compatible features.
- **Patch** versions contain fixes, performance work, documentation, and
  dependency updates.

Releases are cut from `main` after the changelog and package version are
updated, tests pass, and the production deployment is verified. Each release
gets an annotated git tag (`vX.Y.Z`) and a GitHub Release with concise release
notes; the changelog remains the complete record.

[0.13.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.13.0
[0.12.2]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.12.2
[0.12.1]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.12.1
[0.12.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.12.0
[0.11.1]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.11.1
[0.11.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.11.0
[0.10.4]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.10.4
[0.10.3]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.10.3
[0.10.2]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.10.2
[0.10.1]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.10.1
[0.10.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.10.0
[0.9.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.9.0
[0.8.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.8.0
[0.7.1]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.7.1
[0.7.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.7.0
[0.6.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.6.0
[0.5.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.5.0
[0.4.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.4.0
[0.3.1]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.3.1
[0.3.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.3.0
[0.2.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.2.0
[0.1.0]: https://github.com/lealiaxiong/paper-reader/releases/tag/v0.1.0
