# paper-reader-mcp

Local stdio [Model Context Protocol](https://modelcontextprotocol.io/) server for Paper Reader BYOM publishing.

This npm package also bundles the Paper Reader OpenCode skill. You do not need to clone the Paper Reader app repository to install the tools.

## Install

```sh
npx -y paper-reader-mcp install
```

The installer:

1. Copies the bundled Paper Reader skill into your OpenCode skills directory.
2. Prints an MCP `opencode.json` block for the installed `paper-reader-mcp` command.
3. Uses the hosted Paper Reader deployment by default.

Then set the publisher token in the shell that launches OpenCode:

```sh
export PAPER_READER_TOKEN='your-publisher-token'
```

Restart OpenCode after adding the MCP configuration.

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
- `publish_paper`: posts a payload to `POST /api/publish` and returns the ephemeral reader URL.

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
