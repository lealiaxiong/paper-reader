import { NextResponse } from "next/server";
import {
  ArxivMetadataUnavailableError,
  fetchArxivMetadata,
  metadataMatches,
} from "@/lib/arxiv-metadata";
import {
  HandoffStorageError,
  createHandoff,
  type CreateHandoffResult,
} from "@/lib/handoff";
import {
  PublishPayloadError,
  buildHandoffPayload,
  type BuiltHandoff,
} from "@/lib/handoff-payload";
import { apiError } from "@/lib/http";
import { probePaperHtml } from "@/lib/paper";
import { sourcePath } from "@/lib/sources";
import { recordByomPublish, recordSanitizeRejection } from "@/lib/stats";

export interface PublishCoreResult {
  slug: string;
  url: string;
  expiresAt: string;
  deduped: boolean;
  libraryUrl?: string;
}

export interface PublishCoreError {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

export type PublishCoreOutcome =
  | { ok: true; result: PublishCoreResult; status: 200 | 201 }
  | { ok: false; error: PublishCoreError };

/**
 * Shared publish core (M10b): validation, arXiv metadata cross-check,
 * handoff creation, and durable library write — everything after auth,
 * quota, and size checks. Both `POST /api/publish` and the hosted MCP
 * (`POST /api/mcp`) call this so there is exactly one ingestion path.
 */
export async function runPublishCore(
  body: unknown,
  publisherId: string,
): Promise<PublishCoreOutcome> {
  let built: BuiltHandoff;
  try {
    built = buildHandoffPayload(body);
  } catch (err) {
    if (err instanceof PublishPayloadError) {
      await recordByomPublish(false);
      await recordSanitizeRejection();
      return {
        ok: false,
        error: { status: err.status, code: err.code, message: err.message, details: err.details },
      };
    }
    console.error("Unexpected publish validation failure:", err);
    await recordByomPublish(false);
    return {
      ok: false,
      error: { status: 400, code: "INVALID_SCHEMA", message: "The payload could not be validated." },
    };
  }

  const probe = await probePaperHtml(built.arxivId);
  if (probe.available) {
    await recordByomPublish(false);
    return {
      ok: false,
      error: {
        status: 409,
        code: "HTML_AVAILABLE",
        message: "This paper already has a deterministic HTML reader; use that instead.",
        details: { url: sourcePath({ source: "arxiv", id: built.arxivId }), source: probe.provider },
      },
    };
  }

  let metadata;
  try {
    metadata = await fetchArxivMetadata(built.arxivId);
  } catch (err) {
    if (err instanceof ArxivMetadataUnavailableError) {
      await recordByomPublish(false);
      return {
        ok: false,
        error: { status: 503, code: "METADATA_UNAVAILABLE", message: "arXiv metadata is temporarily unavailable; retry shortly." },
      };
    }
    throw err;
  }

  if (!metadata) {
    await recordByomPublish(false);
    return {
      ok: false,
      error: { status: 422, code: "ARXIV_METADATA_MISMATCH", message: "No arXiv metadata was found for this ID." },
    };
  }

  const match = metadataMatches(
    { title: built.title, authors: built.authors },
    metadata,
  );
  if (!match.ok) {
    await recordByomPublish(false);
    return {
      ok: false,
      error: {
        status: 422,
        code: "ARXIV_METADATA_MISMATCH",
        message:
          match.reason === "title"
            ? "The title does not match the arXiv record."
            : "The authors do not match the arXiv record.",
        details: {
          field: match.reason,
          expected: { title: metadata.title, authors: metadata.authors },
        },
      },
    };
  }

  let result: CreateHandoffResult;
  try {
    result = await createHandoff({
      arxivId: built.arxivId,
      publisherId,
      payload: built.payload,
      client: built.client,
    });
  } catch (err) {
    if (err instanceof HandoffStorageError) {
      console.error("Handoff storage failure:", err);
      await recordByomPublish(false);
      return {
        ok: false,
        error: { status: 503, code: "STORAGE_UNAVAILABLE", message: "The handoff could not be stored; retry shortly." },
      };
    }
    throw err;
  }

  await recordByomPublish(true);
  let libraryUrl: string | null = null;
  if (publisherId.startsWith("user:")) {
    try {
      const { upsertByomEntry } = await import("@/lib/byom-library");
      const entry = await upsertByomEntry({
        ownerId: publisherId.slice("user:".length),
        arxivId: built.arxivId,
        payload: built.payload,
        client: built.client,
      });
      if (entry) {
        libraryUrl = `${sourcePath({ source: "arxiv", id: built.arxivId })}?d=${entry.slug}`;
      }
    } catch (err) {
      console.warn("Durable library write failed (handoff still returned):", err);
    }
  }

  const payload: PublishCoreResult = {
    slug: result.record.slug,
    url: `${sourcePath({ source: "arxiv", id: built.arxivId })}?h=${result.record.slug}`,
    expiresAt: new Date(result.record.expiresAt).toISOString(),
    deduped: result.deduped,
    ...(libraryUrl ? { libraryUrl } : {}),
  };
  return { ok: true, result: payload, status: result.deduped ? 200 : 201 };
}

export function toPublishResponse(outcome: PublishCoreOutcome): NextResponse {
  if (!outcome.ok) {
    return apiError(outcome.error.status, outcome.error.code, outcome.error.message, outcome.error.details);
  }
  return NextResponse.json(outcome.result, { status: outcome.status });
}
