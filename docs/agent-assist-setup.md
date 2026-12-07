# Agent Assist setup

Connect your AI agent to Paper Reader. The same tools work everywhere.
New to Agent Assist? Read the [overview](./agent-assist.md).

## Which setup?

| Option | Best for | You’ll need |
|---|---|---|
| Claude web | Adding “In short” notes; no install | A Claude account and a Paper Reader account |
| OpenCode | Papers that only have a PDF | Node.js 18+ and a Paper Reader account |
| Claude Desktop / Claude Code | Using the Claude app you already have | Node.js 18+ and a Paper Reader account |
| ChatGPT Desktop | Using the ChatGPT app you already have | Node.js 18+ and a Paper Reader account |

The local options also need a personal access key from your Paper Reader
account. The account page calls it an **agent key**; you’ll create one in the
steps below.

## Claude web (simplest — no terminal)

You’ll need a Claude account and a Paper Reader account. Sign in or create one
at [Account](/account).

1. In Claude, open **Settings → Connectors → Add custom connector**.
2. Paste `https://paper-reader-omega.vercel.app/api/mcp`.
3. Sign in to Paper Reader if asked, then choose **Allow**.
4. Ask Claude: *Read arXiv:2612.06178 and publish it to Paper Reader.* You
   should get a `/read/arxiv/2612.06178?h=…` link; if you’re signed in, also a
   durable `?d=…` link.

Claude discovers the tools automatically once the connector is added. To
disconnect, open **Connected apps** at [Account](/account) and revoke the
connection.

## OpenCode (best for PDF-only papers)

You’ll need Node.js 18+ and a Paper Reader account. OpenCode runs the tools
locally and reads PDFs natively, so it gives the best figure crops for PDF-only
papers.

The tools package is
[`paper-reader-mcp`](https://www.npmjs.com/package/paper-reader-mcp). Install it
without cloning this repo:

```bash
npx -y paper-reader-mcp install
```

This copies the bundled skill to `~/.opencode/skills/paper-reader/` and prints
the MCP block for `opencode.json`. Paste that block into your OpenCode config
(project or global), or run
`npx -y paper-reader-mcp install --opencode-path ./opencode.json` from the
project root to merge it automatically. `--check` confirms the skill copy; it
does not validate the MCP entry or token.

Sign in to Paper Reader at [Account](/account), choose **Create agent key**,
and export it before launching OpenCode:

```bash
export PAPER_READER_TOKEN='your-agent-key'
```

Restart OpenCode, then ask: *Read arXiv:2612.06178 and publish it to Paper
Reader.* You should get a `/read/arxiv/2612.06178?h=…` link.

## Claude Desktop / Claude Code (local)

You’ll need Node.js 18+ and a Paper Reader account. Sign in, create your agent
key, and export it before installing, because the installer writes it into the
config:

```bash
export PAPER_READER_TOKEN='your-agent-key'
```

Then install one of:

```bash
npx -y paper-reader-mcp install --claude        # Desktop config + skill
npx -y paper-reader-mcp install --claude-code   # ./.mcp.json + ./.claude/skills/paper-reader
```

Run `--claude-code` from the project root; it writes relative paths. Restart
Claude, then ask: *Read arXiv:2612.06178 and publish it to Paper Reader.* The
skill reads PDFs natively and falls back to page rasters when the host cannot
take PDFs.

## ChatGPT Desktop (local)

You’ll need Node.js 18+ and a Paper Reader account. Sign in, create your agent
key, and export it before installing, because the installer writes it into the
config:

```bash
export PAPER_READER_TOKEN='your-agent-key'
npx -y paper-reader-mcp install --chatgpt        # ~/.codex/config.toml (TOML merge)
```

Restart ChatGPT Desktop, then ask: *Read arXiv:2612.06178 and publish it to
Paper Reader.* If you rotate the key, re-run the install so the config picks it
up.

The desktop host has no skills directory. Paste
`~/.paper-reader/skills/paper-reader/SKILL.md` (created by the installer) into
the chat’s instructions. ChatGPT **web** full read+write is
Business/Enterprise/Edu only (Pro is read/fetch-only); use desktop on a
personal plan.

## Troubleshooting

### Claude web

- If Claude answers in chat without a link, ask it explicitly to publish to
  Paper Reader.
- If the connector fails, remove it and add it again under
  **Settings → Connectors**.
- Manage or revoke the connection under **Connected apps** at
  [Account](/account).

### Local installs

- **MCP does not load:** verify the package is installed and restart your
  agent. Run `npx -y paper-reader-mcp install --check` to confirm the skill
  copy, or check the logs from the MCP command for startup errors.
- **`401 UNAUTHORIZED` or `503 PUBLISH_DISABLED`:** reconnect or verify your
  agent key, and confirm the deployment has publishing enabled.
- **Link expired:** local agents can re-send the saved JSON payload with
  `publish_paper`; Claude web should re-read the arXiv PDF. Do not re-read the
  PDF on a local setup unless the saved payload is stale.
- **`409 HTML_AVAILABLE`:** open `/read/arxiv/<your-id>` on the Paper Reader
  site instead. The deterministic reader is preferable for that paper.

## For developers

### Local development

`PAPER_READER_URL` overrides the hosted deployment. Local development from
source works with `npm --prefix mcp run build`, then add the server as shown
in [`mcp/README.md`](../mcp/README.md). Run the app with publishing enabled:

```bash
PUBLISH_TOKENS='your-publisher-token' npm run dev
```

Then set `PAPER_READER_URL=http://localhost:3000` in the MCP config and use
the same token as `PAPER_READER_TOKEN`.

### Calling the API

Engineers can call the API directly. The payload must look like
`paper_format` returns. Successful responses include a short-lived `url` and
its expiry time. The long random code in that URL is what makes the link
private.

```bash
export PAPER_READER_URL="https://paper-reader-omega.vercel.app"
export PAPER_READER_TOKEN="your-publisher-token"

curl -X POST "$PAPER_READER_URL/api/publish" \
  -H "authorization: Bearer $PAPER_READER_TOKEN" \
  -H "content-type: application/json" \
  --data-binary @payload.json
```

`409 HTML_AVAILABLE` means use the HTML/ar5iv reader; `422` means the metadata
or figure source needs fixing; `410` means the link expired and the agent
should rerun; `429` means retry; `503` means metadata or publishing is
temporarily unavailable or disabled.

The `paper-reader-mcp` package uses independent SemVer — currently 0.3.x for
publish API v1 / handoff v1.
