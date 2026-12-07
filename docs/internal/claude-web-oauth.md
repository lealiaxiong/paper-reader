# Claude web: OAuth 2.1 connector plan (M10c)

Status: **in progress** (Dec 2026). Scope is deliberately narrow:
**Claude web only**, on **Supabase Free** and Vercel Hobby.

Phase 1 and the Phase 2 consent UI are implemented (see “Implemented so
far” below). The remaining work needs operator dashboard changes and a live
Claude web account, so it cannot be completed from the repository alone.

This document records the plan agreed after reviewing the deployed connector.
Phase 0 (PDF delivery spike) passed Dec 2026 via 0a — Claude fetched the
arXiv PDF with no upload — so the no-upload web flow is viable pending the
connector E2E.

## Goal

A nontechnical user with a GitHub account can add Paper Reader to Claude web
without a terminal, without a Paper Reader publisher token, and without an
Anthropic API key:

1. Claude → Settings → Connectors → **Add custom connector**.
2. Paste `https://paper-reader-omega.vercel.app/api/mcp`.
3. Claude discovers the OAuth server and registers itself.
4. Paper Reader shows a consent page; the user clicks **Continue with GitHub**
   if needed, then **Allow**.
5. In a chat, the user pastes an arXiv URL (or asks Claude to read it) and the
   existing `paper_format` / `publish_paper` / `publish_explanations` tools run
   with the user's existing Claude plan.

No manual PDF upload. No `PUBLISH_TOKENS`. No provider API key.

## Non-goals

- ChatGPT web (write tools are plan-gated; Business/Enterprise/Edu only).
- Mistral Vibe, Gemini app, Perplexity, Grok (revisit after Claude works).
- Desktop/CLI surfaces; local stdio already works with `pr_` agent keys.
- Server-side PDF parsing or a general server PDF renderer. If the PDF path
  needs rasterization, that is a separate decision with its own cost model.

## Current state (verified against the repo and deployment)

Shipped:

- `POST /api/mcp` — stateless Streamable HTTP, same three tools, same ingest
  cores as `/api/publish` and `/api/explanations`.
- `authenticateMcpRequest` (`src/lib/mcp-bridge.ts`) accepts a Supabase Auth
  access token (Bearer), session cookies, and — since M10c Phase 1 — an
  account-issued `pr_…` agent key as a fallback/spike aid. Operator
  `PUBLISH_TOKENS` are still rejected on this endpoint.
- `/account` supports GitHub sign-in and self-service `pr_…` agent keys.
- `/api/publish` and `/api/explanations` accept `pr_…` keys via
  `authenticatePublisherWithAccounts`.

### Implemented so far (M10c Phase 1 + Phase 2 UI)

- `/.well-known/oauth-protected-resource` and
  `/.well-known/oauth-protected-resource/api/mcp` serve the RFC 9728
  document (`resource`: `<origin>/api/mcp`, `authorization_servers`:
  `NEXT_PUBLIC_SUPABASE_URL`, `scopes_supported`: `openid email profile`).
  Both forms return the same document; see `src/lib/resource-metadata.ts`.
- `POST /api/mcp` 401s carry `WWW-Authenticate: Bearer resource_metadata=…`,
  with `error="invalid_token"` when an invalid Bearer was present.
- `/oauth/consent?authorization_id=…` renders the consent page via
  `supabase.auth.oauth.getAuthorizationDetails` and approve/deny via
  `approveAuthorization` / `denyAuthorization`. Unsigned users are sent
  through GitHub and returned via a validated `next` parameter. The page
  shows client name, scopes, and `redirect_uri`, and blocks authorization
  when the `redirect_uri` host is not in the allowlist (default
  `claude.ai`/`claude.com`, overridable via
  `NEXT_PUBLIC_OAUTH_ALLOWED_REDIRECT_HOSTS`; loopback always allowed).
  Blocked requests cannot approve or deny — they can only close the tab, so
  no code or error is redirected to an unknown host.
  See `src/lib/oauth-host-check.ts`.
- `/auth/callback?next=…` only honours strict same-origin
  `/oauth/consent?authorization_id=…` values; everything else falls back to
  `/account`. See `src/lib/oauth-redirect.ts`.
- `/account` lists OAuth grants (`listGrants`) and revokes them
  (`revokeGrant`), so a user can cut off a connected app without contacting
  the operator.
- Session refresh now covers `/oauth/:path*` (`src/proxy.ts`).
- Verified: 127 unit/route tests pass, `next build` lists both `.well-known`
  routes and `/oauth/consent`, and live smoke against `next dev` confirms
  PRM JSON, both 401 challenge forms, consent 200, and callback allowlist
  behaviour. Host-allowlist and revoke UI are unit-tested at the helper
  level (no browser E2E until the OAuth server is enabled).

### Operator setup still required

Supabase has **two separate** settings. Both are in the project dashboard
(Cloud: **Authentication** in the left sidebar). Free plan is sufficient;
no redeploy is needed for the dashboard toggles themselves.

#### A. `redirectTo` allowlist — GitHub sign-in return

**Authentication → URL Configuration**

- **Site URL:** `https://paper-reader-omega.vercel.app` (production origin;
  also the fallback whenever a `redirectTo` does not match).
- **Redirect URLs** (keep existing entries; add one line per entry):
  - `https://paper-reader-omega.vercel.app/auth/callback**`
  - `http://localhost:3000/auth/callback**` (local dev only)

The consent flow redirects to `/auth/callback?next=/oauth/consent?authorization_id=…`.
A bare `/auth/callback` entry does not match the `?next=` variant and Supabase
silently falls back to Site URL instead of erroring. `**` matches the query
string — this is the entry that makes GitHub login return to consent rather
than `/account`.

#### B. OAuth 2.1 server — where Claude registers itself

**Authentication → OAuth Server** (separate page; sometimes labelled
“Configuration → OAuth Server (BETA)” depending on dashboard version)

1. Toggle **Enable OAuth 2.1 server capabilities** on.
2. **Authorization Path:** `/oauth/consent` (Supabase combines Site URL +
   path and redirects there with `?authorization_id=…`).
3. **Allow dynamic registration / Allow dynamic OAuth apps:** on. This is
   required for Claude: DCR lets the MCP client register itself with its
   own Anthropic redirect URI at connect time. Without it you would have to
   hand-register Anthropic as an **OAuth App** with redirect URIs you do not
   control. **Do not** add Claude under **Authentication → OAuth Apps** —
   DCR replaces manual registration.
4. If the DCR toggle fails to persist (known beta quirk), set it via the
   Management API and re-check the dashboard.

After that, verify in order:

- `GET /.well-known/oauth-protected-resource` returns the Supabase issuer.
- Claude → Settings → Connectors → Add custom connector → paste
  `https://paper-reader-omega.vercel.app/api/mcp` → discover/register →
  GitHub sign-in → consent → list tools.
- Phase 0 PDF test (below) and a full publish + explanations run.

Missing for a standard MCP connector (pre-M10c):

| Requirement | Current state |
| --- | --- |
| `/.well-known/oauth-protected-resource` (RFC 9728) | 404 |
| `/.well-known/oauth-protected-resource/api/mcp` (path form) | 404 |
| `WWW-Authenticate` challenge on `/api/mcp` 401 | absent |
| Supabase OAuth 2.1 server enabled | not configured |
| Dynamic client registration (DCR) | not configured |
| Consent page | absent |
| `pr_` keys on `/api/mcp` | rejected |

The 401 body currently says “or use an account-issued agent key,” but the
hosted bridge does not honour `pr_` keys. That message should be corrected or
the key should be accepted (see Phase 1).

### Supabase Free is sufficient

- OAuth 2.1 Server is in **beta** and available on **all plans**, including
  Free, with **no separate charge**. Sign-ins count toward MAU; Free includes
  50,000 MAU.
- Dynamic client registration is a project setting, not a paid feature.
- The authorization server, `/authorize`, `/token`, `/register`, PKCE, refresh
  tokens, JWKS, and discovery documents are hosted by Supabase. Paper Reader
  implements the consent UI and the resource-side metadata only.
- Vercel Hobby is fine: the consent page is a normal Next.js route and
  `/api/mcp` already runs there.

Caveats: the feature is beta; the dashboard toggle can fail to persist (use
the Management API if so); Free projects pause after inactivity (a live
deployment should stay warm, but do not rely on a dormant staging project).

## Phase 0 — PDF delivery spike (PASSED Dec 2026)

Claude web has no shell, so “point it at the arXiv URL” does not work the way
it does in OpenCode. OAuth only removes the credential; it does **not** put
the PDF in Claude's context. Prove the PDF path first.

**Result: 0a passed.** In a normal claude.ai chat (no connector), the prompt
“What are the properties in table 1 of arXiv:2609.27036?” made Claude fetch
`https://arxiv.org/pdf/2609.27036v1` on its own — no upload, no connector —
and answer from the PDF (the abstract page has no tables, so the answer had
to come from the PDF). The no-upload flow is viable; the §0c fallbacks
(`resource_link`, server page images, deferring web) are not needed. The
remaining E2E step is to confirm a fetched PDF leads to a successful
`paper_format` → `publish_paper` run through the OAuth connector.

### 0a. Does Claude web read an arXiv PDF URL natively?

In a normal claude.ai chat (no connector), ask Claude to read
`https://arxiv.org/pdf/<a-real-id>` and summarise a specific figure. Record
whether it fetches the PDF itself, asks for an upload, or fails.

### 0b. Can a remote MCP tool hand Claude the PDF? (not needed — 0a passed)

Test against the existing connector path with a temporary credential:

- Return a `resource_link` to `https://arxiv.org/pdf/<id>` and ask Claude to
  read it.
- Return a small `fetch_arxiv_pdf` tool result as text + link.
- Do **not** rely on an `application/pdf` embedded-resource blob: the Claude
  hosted connector rejects binary PDF blobs with `-32602 invalid_union`
  (reported Sept–Oct 2026), even though Claude Code accepts the same payload.

If 0a or 0b works, the no-upload flow is viable and Phase 1 proceeds.

### 0c. If neither works (not needed — 0a passed)

Stop and choose explicitly:

1. **`resource_link` + user click** — cheapest, but not seamless.
2. **Page images** — server rasterizes pages to PNG/JPEG and returns image
   content. Claude reads images, but this adds CPU cost and moves PDF work
   onto the server, against the Agent Assist premise.
3. **Keep no-upload on local clients** — Claude Desktop/Code/OpenCode keep the
   native PDF path; Claude web waits.

Do not spend the OAuth week until one of these is chosen.

## Target architecture

```
Claude web
  └─ custom connector: https://paper-reader-omega.vercel.app/api/mcp
       │  401 + WWW-Authenticate: Bearer resource_metadata="…"
       ▼
  /.well-known/oauth-protected-resource[/api/mcp]   (Next.js route)
       │  resource, authorization_servers, scopes_supported
       ▼
  Supabase Auth OAuth 2.1 server  (hosted, Free)
       ├─ /register   (DCR: Claude registers itself)
       ├─ /authorize  (redirects to Paper Reader consent)
       ├─ /token      (PKCE code exchange, refresh)
       └─ discovery / JWKS
       │
       ▼
  /oauth/consent  (Next.js)  → GitHub sign-in if needed → Allow/Deny
       │
       ▼
  POST /api/mcp  (existing)  → authenticateMcpRequest → auth.getUser(bearer)
```

### Protected-resource metadata

Serve the same document at both locations, because clients differ on which
form they try first:

- `/.well-known/oauth-protected-resource`
- `/.well-known/oauth-protected-resource/api/mcp`

Shape:

```json
{
  "resource": "https://paper-reader-omega.vercel.app/api/mcp",
  "authorization_servers": ["https://<project-ref>.supabase.co/auth/v1"],
  "scopes_supported": ["openid", "email", "profile"]
}
```

Use the exact Supabase issuer (`https://<ref>.supabase.co/auth/v1`). The
authorization-server discovery document lives at
`https://<ref>.supabase.co/.well-known/oauth-authorization-server/auth/v1`.
Issuer/path mismatches are the most common silent failure.

### 401 challenge

On an unauthenticated request to `/api/mcp`, keep the JSON error body and add:

```
WWW-Authenticate: Bearer resource_metadata="https://paper-reader-omega.vercel.app/.well-known/oauth-protected-resource"
```

If a Bearer token is present but invalid, use
`error="invalid_token"` and keep `resource_metadata`. Do not emit the
challenge for cookies that authenticated successfully.

### Consent page

`/oauth/consent`:

1. Read `authorization_id` from the query string.
2. Require a signed-in Supabase session; if absent, bounce through GitHub
   OAuth and return to the same consent URL.
3. `supabase.auth.oauth.getAuthorizationDetails(authorization_id)`.
4. If already consented, redirect to the returned `redirect_url`.
5. Otherwise show the client name, scopes, and redirect URI.
6. **Allow** → `approveAuthorization(id, { skipBrowserRedirect: true })`, then
   `window.location.assign(redirect_url)`. **Deny** → `denyAuthorization`.
7. Reject an unknown/expired `authorization_id` with a readable error.

The installed `@supabase/supabase-js` already exposes these methods. Keep the
decision behind a POST/server action with a CSRF-safe form; do not mutate on
GET.

### Sign-in round trip

`/auth/callback` currently exchanges the code and routes home. Add a
validated `next` parameter:

- Only allow same-origin relative paths, or an explicit allowlist
  (`/oauth/consent`).
- Preserve `authorization_id` through the GitHub redirect.
- Return to `/oauth/consent?authorization_id=…` and resume the consent flow.
- Never accept an absolute URL from the query string (open redirect).

### Token verification

The existing `authenticateMcpRequest` path (`client.auth.getUser(bearer)`)
works for Supabase OAuth access tokens; no new verifier is needed for the
first ship. Handle expiry by returning 401 so the MCP client refreshes. Keep
the extra network call in mind; it is acceptable for a stateless endpoint.

### Scopes are a gate, not a permission system

Supabase scopes are checked at authorization time. Once a token passes
`/api/mcp`, it can call every registered tool. Do not advertise a read-only
scope unless the tool layer enforces it. If read/write separation is needed,
enforce it in `publish_paper` / `publish_explanations` from the granted scope
or from server-side policy.

## Work breakdown (Claude web only)

Estimates assume one developer who knows this repo, after Phase 0 passes.

| Piece | Effort | Files / notes |
| --- | ---: | --- |
| Enable Supabase OAuth 2.1 + DCR, set Site URL and authorization path | 0.5 d | Supabase dashboard or Management API; beta quirk |
| PRM routes (root + path form), cache/CORS headers | 0.5–1 d | `src/app/.well-known/oauth-protected-resource/…/route.ts`; tests |
| `WWW-Authenticate` on `/api/mcp` 401 + message fix | 0.25 d | `src/app/api/mcp/route.ts`; keep JSON body |
| Consent page + decision action | 1–2 d | `src/app/oauth/consent/page.tsx`; `getAuthorizationDetails` / `approveAuthorization` / `denyAuthorization` |
| Preserve `authorization_id` through GitHub sign-in | 0.5 d | `src/app/auth/callback/route.ts`; validate `next` |
| Verify Supabase OAuth JWT on `/api/mcp` | 0.5 d | Existing `authenticateMcpRequest`; add integration test with a real token |
| Claude web end-to-end + PDF path | 1–2 d | Real connector, real arXiv paper, publish + explanations |
| Tests, docs, security pass | 0.5–1 d | Unit + staging run; update README/docs |

**Expected total: 5–7 working days**, with Phase 0 as a separate 1-day gate.

### Cheap validation path (optional, 0.5–1 day)

If Claude's custom-connector UI accepts a custom `Authorization` header,
accept `pr_…` keys on `/api/mcp` first:

- `authenticateMcpRequest` falls back to `verifyApiToken` when the Bearer is
  not a Supabase JWT.
- Add `Authorization: Bearer pr_…` in the connector setup.
- This validates the connector + PDF path without building consent UI.
- It is not the final UX: the user still pastes a key, and Claude may only
  support OAuth for custom connectors. Treat it as a spike aid or fallback,
  not a replacement for the OAuth goal.

## Security and privacy

- **Broader token than `pr_`.** A Supabase user JWT is not bound to
  `/api/mcp` (no RFC 8707 resource indicator in Supabase today), so it can
  call other user-scoped APIs. RLS limits the damage; this is not
  least-privilege. Document it and revisit if Supabase adds resource binding.
- **DCR is open registration.** Any client can register; the consent screen is
  the gate. The consent page enforces a `redirect_uri` host allowlist
  (default `claude.ai`/`claude.com`) and blocks unrecognized hosts before any
  grant is issued, so a lookalike `client_name` alone is not enough — the
  user must also see an allowed redirect host. Add basic abuse monitoring
  and keep redirect-URI review in mind.
- **Consent CSRF/state.** Use a POST form with a per-session token; do not
  approve on GET. Validate `authorization_id` server-side.
- **Open redirects.** Validate the post-login `next` path. Never echo an
  arbitrary `redirect_url`.
- **Revocation.** `/account` lists OAuth grants and revokes them via
  `revokeGrant`, invalidating refresh tokens for that client. Already-issued
  access tokens remain valid until expiry. Users can also revoke from
  Supabase.
- **Audit identity.** `publisherId` stays `user:<uuid>`, so rate limits,
  quotas, library ownership, and takedown behave exactly like the stdio path.
- **No token logging.** Keep bearer tokens and capability slugs out of logs.
- **Unchanged limits.** `MAX_MCP_BYTES`, per-publisher daily quotas,
  sanitization, and `ENABLE_BYOM_INGEST` still apply.

## Testing

Unit / route tests:

- PRM document shape, `resource` equals the MCP URL, issuer matches env.
- Both PRM paths return the same document.
- `/api/mcp` 401 carries `WWW-Authenticate` with `resource_metadata`; invalid
  Bearer adds `invalid_token`.
- Consent: missing session redirects to sign-in; unknown ID errors; approve
  and deny call the right Supabase methods; GET never mutates.
- `/auth/callback` rejects absolute/off-origin `next`.
- `authenticateMcpRequest` accepts a Supabase OAuth access token and still
  rejects an operator `PUBLISH_TOKEN`.

Integration / staging:

- Real Claude web connector: add URL → discover → register → GitHub sign-in →
  consent → list tools.
- Paste a real arXiv URL and publish a PDF-only paper end to end, with the
  PDF path chosen in Phase 0.
- Publish explanations, open the returned reader URL, verify figures.
- Expire/refresh the access token mid-session; confirm reconnect, not a hang.

Regression:

- Local stdio with a `pr_` key still works for OpenCode/Claude Desktop.
- `/api/publish` and `/api/explanations` still accept `pr_` keys.
- Anonymous reading and handoff links are unaffected.
- Feature flags still disable Agent Assist writes without touching reading.

## Acceptance criteria

1. A new Claude web user with only a Claude plan and a GitHub account can add
   the connector and publish a paper without a terminal, `PUBLISH_TOKENS`, or
   an Anthropic API key.
2. The connector authenticates via OAuth 2.1 discovery + DCR + consent; no
   long-lived Paper Reader token is pasted.
3. The user can point Claude at an arXiv URL and get a published Paper Reader
   page without manually uploading the PDF.
4. `publisherId` is the GitHub-backed Supabase user; library, quotas, and
   takedown match the account path.
5. `pr_` / operator tokens remain valid for stdio and ingest routes.
6. Tests above pass; docs reflect the shipped behaviour.

## Risks

| Risk | Mitigation |
| --- | --- |
| Claude web cannot read an arXiv PDF URL and rejects PDF blobs | Phase 0 gate; choose `resource_link`, page images, or defer |
| Supabase OAuth 2.1 beta quirks (toggle, DCR, issuer path) | Management API; staging project; pin issuer exactly |
| Discovery works but Claude fails silently | Test with real connector early; log 401/PRM requests; compare against Supabase docs |
| Consent/sign-in round trip loses `authorization_id` | Explicit `next` handling + tests; keep the parameter in the consent URL |
| JWT is broader than `pr_` | Document; rely on RLS + consent; revisit resource indicators |
| Client refresh/token expiry | Return 401 so the client refreshes; test mid-session expiry |
| Scope creep into ChatGPT/Mistral/Gemini | Keep this doc Claude-only; open a new decision for each client |

## Open questions

- Does Claude web's connector UI accept a custom header, or OAuth only? This
  decides whether the `pr_` fallback is a real option.
- Does Claude follow a `resource_link` to a PDF automatically, or require a
  click?
- Which PDF fallback is acceptable if native URL reading fails: `resource_link`
  (cheap, less seamless) or server-rendered page images (seamless, CPU cost)?
- Do we need a “Connected apps” revoke UI at launch, or is Supabase's grant
  management enough for the first iteration?

## References

- RFC 9728 — OAuth 2.0 Protected Resource Metadata.
- MCP authorization spec — resource metadata, `WWW-Authenticate`, DCR, PKCE.
- Supabase — OAuth 2.1 Server / MCP authentication docs (beta, all plans).
- [`docs/agent-assist.md`](../agent-assist.md) — Agent Assist contract
  and client surfaces.
- [`docs/handoff-api.md`](../handoff-api.md) — publish/explanations contract.
- [`ROADMAP.md`](../../ROADMAP.md) — M10 adapter milestone.
