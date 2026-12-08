# paper-reader-mcp

Local stdio [Model Context Protocol](https://modelcontextprotocol.io/) server for Paper Reader Agent Assist: PDF-only papers and “In short” figure notes.

This npm package also bundles the Paper Reader OpenCode skill. You do not need to clone the Paper Reader app repository to install the tools.

## Install

```sh
npx -y paper-reader-mcp install
```

The installer:

1. Copies the bundled Paper Reader skill into your OpenCode skills directory.
2. Prints an MCP `opencode.json` block for the installed `paper-reader-mcp` command.
3. Uses the hosted Paper Reader deployment by default.

To merge the MCP entry into an existing `opencode.json` instead of copying the
printed block by hand (the file is validated; other keys are preserved):

```sh
npx -y paper-reader-mcp install --opencode-path ./opencode.json
```

Verify the installation any time with:

```sh
npx -y paper-reader-mcp install --check
```

Then set the publisher token in the shell that launches OpenCode:

```sh
export PAPER_READER_TOKEN='your-publisher-token'
```

Restart OpenCode after adding the MCP configuration.

## Claude Desktop / Claude Code

The same binary works via stdio — no OpenCode needed:

```sh
npx -y paper-reader-mcp install --claude        # Desktop config + skill
npx -y paper-reader-mcp install --claude-code   # ./.mcp.json + ./.claude/skills/paper-reader
export PAPER_READER_TOKEN='your-publisher-token'
```

Restart Claude afterwards (Desktop ≥ `claude_desktop_config.json` under
`mcpServers`; Code uses `./.mcp.json`). Override the paths with
`--claude <path>` / `--claude-code <path>`. Desktop reads the token from the
config file itself (shell env never reaches it), so set it before installing
or it lands empty.

## ChatGPT Desktop

```sh
export PAPER_READER_TOKEN='your-publisher-token'
npx -y paper-reader-mcp install --chatgpt        # ~/.codex/config.toml (TOML merge)
```

Restart ChatGPT Desktop afterwards. Also paste the skill the installer copies
to `~/.paper-reader/skills/paper-reader/SKILL.md` into your chat's instructions
(the desktop host has no skills directory to install into). Set the token
before installing, since it is written into the config.

## OpenCode configuration

```json
{
  "mcp": {
    "paper-reader": {
      "type": "local",
      "command": ["npx", "-y", "paper-reader-mcp"],
      "environment": {
        "PAPER_READER_URL": "https://paper-reader-omega.vercel.app",
        "PAPER_READER_TOKEN": "{env:PAPER_READER_TOKEN}"
      }
    }
  }
}
```

`PAPER_READER_URL` defaults to the hosted deployment. Override it only for local development:

```sh
export PAPER_READER_URL='http://localhost:3000'
PUBLISH_TOKENS='your-publisher-token' npm run dev
```

## Tools

- `paper_format`: returns the publish JSON Schema and a worked example.
- `find_library_paper`: checks the signed-in account’s durable library for an arXiv ID and returns the existing `?d=` URL when found.
- `publish_paper`: posts a payload to `POST /api/publish` and returns the ephemeral reader URL. With an account-issued key it also returns a durable `?d=` library URL (`saved to library: …`).
- `publish_explanations`: posts “In short” figure notes to `POST /api/explanations` for a paper URL and returns its reader URL (overlay `?e=`, the same `?h=` URL when updating an Agent Assist handoff in place, or the same `?d=` URL when updating an owned durable library copy in place).

## Compatibility

`paper-reader-mcp` is versioned independently of the Paper Reader app. The
0.2.x line targets the app's publish API v1 (handoff v1, `?h=` offers,
`pdfPage`/`bbox` figure crops) and only needs the hosted deployment's
`POST /api/publish` contract. The 0.3.x line adds `publish_explanations`
(`POST /api/explanations`, “In short” note overlays `?e=`) against the same contract.
The 0.4.x line adds `find_library_paper` and in-place “In short” updates for
durable `?d=` library links. The 0.5.x line adds optional `bibliography`
entries and `@@R{...}@@` citation markers to `publish_paper`. The 0.6.x line
adds optional `sections` for the reader table of contents.
Payload evolution stays additive: a newer tools
release keeps working against an older hosted deployment, and the app rejects
unknown fields rather than silently accepting schema drift.

## Environment

- `PAPER_READER_URL`: base URL, for example `https://paper-reader-omega.vercel.app` or `http://localhost:3000` for local development.
- `PAPER_READER_TOKEN`: a publisher bearer token accepted by `PUBLISH_TOKENS` on the server.

`PAPER_READER_URL` is the Paper Reader site origin (the same URL you open in a browser), not the paper URL; the MCP server posts to `${PAPER_READER_URL}/api/publish`.

## Repository development

```sh
npm --prefix mcp install
npm --prefix mcp run build
```

For local development, use `http://localhost:3000` and set `PUBLISH_TOKENS` on the local server.
