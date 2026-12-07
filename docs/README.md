# Paper Reader documentation

Start with the root [README](../README.md) for the product overview and quick
start. This folder holds the deeper contracts, setup guides, and operator notes.

## User and integrator docs

| Doc | Audience | What it covers |
|---|---|---|
| [Agent Assist contract](./agent-assist.md) | agent authors, integrators | What the agent emits, what the server enforces, and what the reader renders. |
| [Agent Assist setup](./agent-assist-setup.md) | users | Install and connect OpenCode, Claude Desktop/Code, Claude web, or ChatGPT Desktop. Also rendered at `/docs/agent-assist/setup`. |
| [Handoff API](./handoff-api.md) | developers | Concrete routes, payloads, TTLs, errors, and storage for publish, explanations, handoff, and the durable library. |
| [Operations runbook](./operations.md) | operators | Feature flags, incident response, rollback, retention, takedown, and privacy posture. |

## Internal notes

These describe how the current implementation was designed. They are kept for
maintainers and are not needed to use Agent Assist.

| Doc | What it covers |
|---|---|
| [Agent Assist design notes](./internal/agent-assist-design.md) | Problem framing, why OpenCode came first, architecture, deliverables, phasing, resolved decisions, open questions. |
| [Claude web OAuth plan](./internal/claude-web-oauth.md) | Hosted connector design, OAuth flow, work breakdown, risks, and current status. |

## In-app docs

The site mirrors the user-facing pieces:

- `/docs/agent-assist` — overview and both use cases.
- `/docs/agent-assist/setup` — rendered from `agent-assist-setup.md`.

When updating setup instructions, edit `agent-assist-setup.md`; the in-app page
reads it at build time.
