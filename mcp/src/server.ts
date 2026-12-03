#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  configFromEnv,
  formatPaperFormat,
  publishExplanations,
  publishPaper,
} from "./publish.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const installMode =
    args.includes("install") ||
    args.includes("--check") ||
    args.includes("--config") ||
    args.includes("--opencode-path");
  if (installMode) {
    try {
      const { install } = await import("./install.js");
      install({ args });
    } catch (err) {
      console.error(err instanceof Error ? err.message : "Install failed");
      process.exit(1);
    }
    return;
  }

  const server = new McpServer({ name: "paper-reader-mcp", version: "0.3.4" });

  server.registerTool(
    "paper_format",
    {
      title: "Get the Paper Reader publish format",
      description:
        "Start every BYOM paper here: returns the publish JSON Schema and a worked example. Always call this first.",
      inputSchema: {},
    },
    async () => {
      const text = formatPaperFormat();
      return {
        content: [{ type: "text", text }],
        isError: false,
      };
    },
  );

  server.registerTool(
    "publish_paper",
    {
      title: "Publish a BYOM paper",
      description:
        "Publishes your model-extracted arXiv payload to Paper Reader and returns its reader URL. Emit p1…/f1… ids, ordered mathTex, @@K{0}@@ placeholders, verbatim captions, and pdfPage/bbox figures per paper_format; let the server recompute the figure map.",
      inputSchema: {
        arxivId: z.string(),
        title: z.string(),
        authors: z.array(z.string()),
        paragraphs: z.array(z.record(z.string(), z.unknown())),
        figures: z.array(z.record(z.string(), z.unknown())),
        paraFigureMap: z
          .record(z.string(), z.array(z.string()))
          .optional(),
        client: z.record(z.string(), z.unknown()).optional(),
      },
    },
    async (args) => {
      try {
        const config = configFromEnv();
        const payload: Record<string, unknown> = { ...(args as object) };
        const result = await publishPaper(config, payload);
        const text = `${result.url} (expires ${result.expiresAt}${
          result.deduped ? "; deduped" : ""
        }${
          result.libraryUrl
            ? `; saved to library: ${result.libraryUrl}`
            : ""
        })`;
        return {
          content: [{ type: "text", text }],
          isError: false,
        };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Publish failed";
        return {
          content: [{ type: "text", text: `Error: ${message}` }],
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    "publish_explanations",
    {
      title: "Publish figure explanations for a paper",
      description:
        "Attaches plain-English figure glosses to a Paper Reader paper URL, or updates a BYOM handoff's glosses in place. Pass the paper's /read/arxiv/<id> URL (with ?h= for a BYOM handoff) and glosses keyed by figure id. Keep glosses 1-2 sentences, plain text, at most 500 characters; never invent numbers.",
      inputSchema: {
        paperUrl: z.string(),
        explanations: z.record(z.string(), z.string()),
        client: z
          .object({
            name: z.string().max(80).optional(),
            model: z.string().max(120).optional(),
            skillVersion: z.string().max(40).optional(),
          })
          .optional(),
      },
    },
    async (args) => {
      try {
        const config = configFromEnv();
        const result = await publishExplanations(config, {
          paperUrl: args.paperUrl,
          explanations: args.explanations,
          ...(args.client ? { client: args.client } : {}),
        });
        const text = `${result.url} (expires ${result.expiresAt})`;
        return {
          content: [{ type: "text", text }],
          isError: false,
        };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Publish failed";
        return {
          content: [{ type: "text", text: `Error: ${message}` }],
          isError: true,
        };
      }
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

await main();
