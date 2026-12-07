import { createGloss, GlossStorageError } from "@/lib/gloss";
import {
  ExplanationsPayloadError,
  buildExplanationsPayload,
} from "@/lib/gloss-payload";
import {
  getHandoff,
  HandoffStorageError,
  SLUG_PATTERN,
  updateHandoffExplanations,
} from "@/lib/handoff";
import {
  getByomEntry,
  updateByomEntryExplanations,
} from "@/lib/byom-library";
import { recordExplanationPublish } from "@/lib/stats";
import { sourcePath } from "@/lib/sources";

export interface ExplanationsCoreResult {
  slug: string;
  url: string;
  expiresAt?: string;
  updatedAt?: string;
  durable?: boolean;
  updated?: boolean;
}

export interface ExplanationsCoreError {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

export type ExplanationsCoreOutcome =
  | { ok: true; result: ExplanationsCoreResult; status: 200 | 201 }
  | { ok: false; error: ExplanationsCoreError };

export interface ExplanationsAuth {
  publisherId?: string;
  admin?: boolean;
}

/**
 * Shared explanations ingest (M10b): validate and write a gloss overlay,
 * handoff update, or durable-library update. Both `POST /api/explanations` and the hosted MCP call
 * this so there is one trust boundary. Callers handle flags, auth,
 * rate limits, and body-size checks.
 */
export async function runExplanationsCore(
  body: unknown,
  auth: ExplanationsAuth,
): Promise<ExplanationsCoreOutcome> {
  let built;
  try {
    built = buildExplanationsPayload(body);
  } catch (err) {
    if (err instanceof ExplanationsPayloadError) {
      await recordExplanationPublish(false);
      return {
        ok: false,
        error: { status: err.status, code: err.code, message: err.message, details: err.details },
      };
    }
    console.error("Unexpected explanations validation failure:", err);
    await recordExplanationPublish(false);
    return {
      ok: false,
      error: { status: 400, code: "INVALID_SCHEMA", message: "The explanations could not be validated." },
    };
  }

  if (built.slug) {
    if (!SLUG_PATTERN.test(built.slug)) {
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 404, code: "HANDOFF_NOT_FOUND", message: "That handoff does not exist." } };
    }
    let record;
    try {
      record = await getHandoff(built.slug);
    } catch (err) {
      if (err instanceof HandoffStorageError) {
        await recordExplanationPublish(false);
        return { ok: false, error: { status: 503, code: "STORAGE_UNAVAILABLE", message: "The handoff could not be read; retry shortly." } };
      }
      throw err;
    }
    if (!record) {
      await recordExplanationPublish(false);
      return {
        ok: false,
        error: { status: 410, code: "HANDOFF_EXPIRED", message: "This handoff has expired. Re-run your agent to generate a new link." },
      };
    }
    if (built.arxivId && built.arxivId !== record.arxivId) {
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 422, code: "INVALID_ARXIV_ID", message: "The arxivId does not match this handoff." } };
    }
    if (!auth.admin && auth.publisherId !== record.publisherId) {
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 403, code: "FORBIDDEN", message: "This handoff belongs to another publisher." } };
    }
    try {
      const updated = await updateHandoffExplanations(
        built.slug,
        built.explanations,
        built.client,
      );
      if (!updated) {
        await recordExplanationPublish(false);
        return { ok: false, error: { status: 410, code: "HANDOFF_EXPIRED", message: "This handoff has expired." } };
      }
      await recordExplanationPublish(true);
      return {
        ok: true,
        status: 200,
        result: {
          slug: updated.slug,
          url: `${sourcePath({ source: "arxiv", id: updated.arxivId })}?h=${updated.slug}`,
          expiresAt: new Date(updated.expiresAt).toISOString(),
          updated: true,
        },
      };
    } catch (err) {
      if (err instanceof HandoffStorageError) {
        console.error("Handoff update failure:", err);
        await recordExplanationPublish(false);
        return { ok: false, error: { status: 503, code: "STORAGE_UNAVAILABLE", message: "The handoff could not be updated; retry shortly." } };
      }
      throw err;
    }
  }

  if (built.librarySlug) {
    if (!SLUG_PATTERN.test(built.librarySlug)) {
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 404, code: "LIBRARY_NOT_FOUND", message: "That library paper does not exist." } };
    }
    const entry = await getByomEntry(built.librarySlug);
    if (!entry) {
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 404, code: "LIBRARY_NOT_FOUND", message: "That library paper does not exist." } };
    }
    if (built.arxivId && built.arxivId !== entry.arxivId) {
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 422, code: "INVALID_ARXIV_ID", message: "The arxivId does not match this library paper." } };
    }
    if (!auth.admin && auth.publisherId !== `user:${entry.ownerId}`) {
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 403, code: "FORBIDDEN", message: "This library paper belongs to another account." } };
    }
    const updated = await updateByomEntryExplanations(
      built.librarySlug,
      built.explanations,
      built.client,
    );
    if (!updated) {
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 503, code: "STORAGE_UNAVAILABLE", message: "The library paper could not be updated; retry shortly." } };
    }
    await recordExplanationPublish(true);
    return {
      ok: true,
      status: 200,
      result: {
        slug: updated.slug,
        url: `${sourcePath({ source: "arxiv", id: updated.arxivId })}?d=${updated.slug}`,
        updatedAt: updated.updatedAt,
        durable: true,
        updated: true,
      },
    };
  }

  if (!built.arxivId) {
    await recordExplanationPublish(false);
    return { ok: false, error: { status: 400, code: "INVALID_SCHEMA", message: "Provide a handoff slug, library slug, or arxivId." } };
  }

  try {
    const gloss = await createGloss({
      arxivId: built.arxivId,
      publisherId: auth.publisherId ?? "",
      explanations: built.explanations,
      ...(built.client ? { client: built.client } : {}),
    });
    await recordExplanationPublish(true);
    return {
      ok: true,
      status: 201,
      result: {
        slug: gloss.slug,
        url: `${sourcePath({ source: "arxiv", id: gloss.arxivId })}?e=${gloss.slug}`,
        expiresAt: new Date(gloss.expiresAt).toISOString(),
      },
    };
  } catch (err) {
    if (err instanceof GlossStorageError) {
      console.error("Gloss storage failure:", err);
      await recordExplanationPublish(false);
      return { ok: false, error: { status: 503, code: "STORAGE_UNAVAILABLE", message: "The explanations could not be stored; retry shortly." } };
    }
    throw err;
  }
}
