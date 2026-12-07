import { NextResponse, type NextRequest } from "next/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { authenticateMcpRequest } from "@/lib/mcp-bridge";
import { wwwAuthenticateChallenge } from "@/lib/resource-metadata";
import { runPublishCore } from "@/lib/publish-core";
import { runExplanationsCore } from "@/lib/explanations-core";
import {
  findByomEntryByArxivId,
  libraryPaperSummary,
} from "@/lib/byom-library";
import { formatPaperFormat, parsePaperUrl } from "@/lib/mcp-tool";

export const maxDuration = 30;

// Match the ingest limit (MAX_PAYLOAD_BYTES on /api/publish). The JSON-RPC
// wrapper adds little overhead, so a full paper with text+html duplicated
// fits. Authenticated-only: the size check runs after identity is known.
const MAX_MCP_BYTES = 2 * 1024 * 1024;

/**
 * Hosted (remote) MCP endpoint for Claude/ChatGPT web (M10b/M10c). Stateless
 * Streamable HTTP: one POST per request, no server-held session. Identity
 * is the caller's Supabase access token, session cookie, or account-issued
 * agent key — never an operator publisher token. Tools run the same ingest
 * cores and auth as POST /api/publish + POST /api/explanations (in-process,
 * one trust boundary, identical rate limits/quotas).
 *
 * Unauthenticated responses carry `WWW-Authenticate` with
 * `resource_metadata` (RFC 9728) so MCP clients can discover the OAuth
 * authorization server instead of failing silently.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateMcpRequest(req);
  if (!auth) {
    const hasBearer = Boolean(
      (req.headers.get("authorization") ?? "").trim().length > 0,
    );
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message:
            "Sign in with your Paper Reader account (OAuth) or use an account-issued agent key.",
        },
      },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": wwwAuthenticateChallenge(
            req.nextUrl.origin,
            hasBearer,
          ),
        },
      },
    );
  }

  const declaredLength = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_MCP_BYTES) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request body too large" } }, { status: 413 });
  }
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  if (Buffer.byteLength(raw) > MAX_MCP_BYTES) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request body too large" } }, { status: 413 });
  }

  const server = new McpServer(
    { name: "paper-reader-mcp-remote", version: "0.3.3" },
    { capabilities: { tools: {} } },
  );

  server.registerTool(
    "paper_format",
    {
      title: "Get the Paper Reader publish format",
      description: "Start every Agent Assist paper here: returns the publish JSON Schema and a worked example. Always call this first.",
      inputSchema: {},
    },
    async () => ({
      content: [{ type: "text" as const, text: formatPaperFormat() }],
      isError: false,
    }),
  );

  server.registerTool(
    "find_library_paper",
    {
      title: "Find a saved library paper",
      description: "Check whether the signed-in Paper Reader account already has a durable Agent Assist library copy for an arXiv paper. Call this before parsing a PDF or adding \"In short\" notes so you can reuse the existing ?d= link instead of republishing. Returns found, the ?d= URL, title, updated time, and whether it already has notes.",
      inputSchema: {
        arxivId: z.string().regex(/^\d{4}\.\d{4,5}$/),
      },
    },
    async (args) => {
      try {
        if (!auth.publisherId.startsWith("user:")) {
          return {
            content: [
              {
                type: "text" as const,
                text: "Error: Library lookup needs an account identity.",
              },
            ],
            isError: true,
          };
        }
        const entry = await findByomEntryByArxivId(
          auth.publisherId.slice("user:".length),
          args.arxivId,
        );
        if (!entry) {
          return {
            content: [{ type: "text" as const, text: `Not in library: ${args.arxivId}` }],
            isError: false,
          };
        }
        const summary = libraryPaperSummary(entry);
        const text = `Found: ${summary.url} (title: ${summary.title}; updated ${summary.updatedAt}; “In short” notes: ${summary.hasNotes ? "yes" : "no"}${summary.explainedFigureIds.length ? ` (${summary.explainedFigureIds.join(", ")})` : ""})`;
        return { content: [{ type: "text" as const, text }], isError: false };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Lookup failed";
        return { content: [{ type: "text" as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  server.registerTool(
    "publish_paper",
    {
      title: "Publish a paper with Agent Assist",
      description: "Publishes your agent-extracted arXiv payload to Paper Reader and returns its reader URL. Emit p1…/f1… ids, ordered mathTex, @@K{0}@@ placeholders, verbatim captions, and pdfPage/bbox figures per paper_format; let the server recompute the figure map.",
      inputSchema: {
        arxivId: z.string(),
        title: z.string(),
        authors: z.array(z.string()),
        paragraphs: z.array(z.record(z.string(), z.unknown())),
        figures: z.array(z.record(z.string(), z.unknown())),
        paraFigureMap: z.record(z.string(), z.array(z.string())).optional(),
        client: z
          .object({
            name: z.string().max(80).optional(),
            model: z.string().max(120).optional(),
            skillVersion: z.string().max(40).optional(),
          })
          .strict()
          .optional(),
      },
    },
    async (args) => {
      const payload: Record<string, unknown> = { ...(args as object) };
      const outcome = await runPublishCore(payload, auth.publisherId);
      if (!outcome.ok) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: ${outcome.error.message}${outcome.error.code ? ` [${outcome.error.code}]` : ""}`,
            },
          ],
          isError: true,
        };
      }
      const { result } = outcome;
      const text = `${result.url} (expires ${result.expiresAt}${
        result.deduped ? "; deduped" : ""
      }${result.libraryUrl ? `; saved to library: ${result.libraryUrl}` : ""})`;
      return { content: [{ type: "text" as const, text }], isError: false };
    },
  );

  server.registerTool(
    "publish_explanations",
    {
      title: 'Add "In short" figure notes',
      description: "Adds plain-English \"In short\" notes to a Paper Reader paper URL, updates an Agent Assist handoff's notes in place for ?h= URLs, or updates an owned durable library copy in place for ?d= URLs. Pass the paper URL and notes keyed by figure id. Keep each note 1-2 sentences, plain text, at most 500 characters; never invent numbers.",
      inputSchema: {
        paperUrl: z.string(),
        explanations: z.record(z.string(), z.string()),
        client: z
          .object({
            name: z.string().max(80).optional(),
            model: z.string().max(120).optional(),
            skillVersion: z.string().max(40).optional(),
          })
          .strict()
          .optional(),
      },
    },
    async (args) => {
      try {
        const parsed = parsePaperUrl(args.paperUrl);
        const outcome = await runExplanationsCore(
          {
            ...(parsed.slug ? { slug: parsed.slug } : {}),
            ...(parsed.librarySlug ? { librarySlug: parsed.librarySlug } : {}),
            arxivId: parsed.arxivId,
            explanations: args.explanations,
            ...(args.client ? { client: args.client } : {}),
          },
          { publisherId: auth.publisherId },
        );
        if (!outcome.ok) {
          return {
            content: [
              {
                type: "text" as const,
                text: `Error: ${outcome.error.message}${outcome.error.code ? ` [${outcome.error.code}]` : ""}`,
              },
            ],
            isError: true,
          };
        }
        const text = outcome.result.durable
          ? `${outcome.result.url} (saved to library; updated ${outcome.result.updatedAt ?? "just now"})`
          : `${outcome.result.url} (expires ${outcome.result.expiresAt})`;
        return { content: [{ type: "text" as const, text }], isError: false };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Publish failed";
        return { content: [{ type: "text" as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true,
  });
  await server.connect(transport);
  // `raw` was already read above for the size check; the SDK transport reads
  // the live body stream itself, so hand it a fresh Request with the bytes
  // instead of the consumed one (otherwise initialize fails to parse).
  const forwarded = new Request(req.url, {
    method: req.method,
    headers: req.headers,
    body: raw,
  });
  return transport.handleRequest(forwarded);
}

export async function GET(req: NextRequest) {
  void req;
  return NextResponse.json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use POST." } }, { status: 405 });
}

export async function DELETE() {
  return NextResponse.json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use POST." } }, { status: 405 });
}
