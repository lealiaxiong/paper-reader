#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  configFromEnv,
  findLibraryPaper,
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
        "Start every Agent Assist paper here: returns the publish JSON Schema and a worked example. Always call this first.",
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
    "find_library_paper",
    {
      title: "Find a saved library paper",
      description:
        "Check whether the signed-in Paper Reader account already has a durable Agent Assist library copy for an arXiv paper. Call this before parsing a PDF or adding \"In short\" notes so you can reuse the existing ?d= link instead of republishing. Returns found, the ?d= URL, title, updated time, and whether it already has notes.",
      inputSchema: {
        arxivId: z.string().regex(/^\d{4}\.\d{4,5}$/),
      },
    },
    async (args) => {
      try {
        const result = await findLibraryPaper(
          configFromEnv(),
          args.arxivId,
        );
        const text = result.found
          ? `Found: ${result.url} (title: ${result.title}; updated ${result.updatedAt}; “In short” notes: ${result.hasNotes ? "yes" : "no"}${result.explainedFigureIds?.length ? ` (${result.explainedFigureIds.join(", ")})` : ""})`
          : `Not in library: ${args.arxivId}`;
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
    "publish_paper",
    {
      title: "Publish a paper with Agent Assist",
      description:
        "Publishes your agent-extracted arXiv payload to Paper Reader and returns its reader URL. Emit p1…/f1… ids, ordered mathTex, @@K{0}@@ placeholders, verbatim captions, and pdfPage/bbox figures per paper_format; let the server recompute the figure map.",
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
      title: 'Add "In short" figure notes',
      description:
        "Adds plain-English \"In short\" notes to a Paper Reader paper URL, updates an Agent Assist handoff's notes in place for ?h= URLs, or updates an owned durable library copy in place for ?d= URLs. Pass the paper's /read/arxiv/<id> URL and notes keyed by figure id. Keep each note 1-2 sentences, plain text, at most 500 characters; never invent numbers.",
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
        const text = result.durable
          ? `${result.url} (saved to library; updated ${result.updatedAt ?? "just now"})`
          : `${result.url} (expires ${result.expiresAt})`;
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
