/**
 * Client-shaped MCP tool helpers (M10b). These mirror the published
 * `paper-reader-mcp` package's INSTRUCTIONS/SCHEMA/EXAMPLE so the hosted
 * server advertises the same contract without a circular dependency on
 * the tools package. Keep the two in sync when the contract changes
 * (test/mcp.test.ts pins the shape).
 */

import { formatPaperFormat as formatFromTools } from "../../mcp/src/publish";
import { parsePaperUrl as parseFromTools } from "../../mcp/src/publish";

export function formatPaperFormat(): string {
  return formatFromTools({ surface: "remote" });
}

export function parsePaperUrl(paperUrl: string): {
  arxivId?: string;
  slug?: string;
  eSlug?: string;
  librarySlug?: string;
} {
  return parseFromTools(paperUrl) as {
    arxivId?: string;
    slug?: string;
    eSlug?: string;
    librarySlug?: string;
  };
}
