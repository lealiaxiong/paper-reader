import { NextResponse, type NextRequest } from "next/server";
import { createGloss, GlossStorageError } from "@/lib/gloss";
import {
  ExplanationsPayloadError,
  MAX_GLOSS_BYTES,
  buildExplanationsPayload,
} from "@/lib/gloss-payload";
import {
  getHandoff,
  HandoffStorageError,
  SLUG_PATTERN,
  updateHandoffExplanations,
} from "@/lib/handoff";
import { apiError } from "@/lib/http";
import { isEnabled } from "@/lib/flags";
import { overDailyQuota } from "@/lib/ratelimit";
import {
  authenticatePublisherWithAccounts,
  isAdminRequest,
  isPublishConfigured,
} from "@/lib/publish-auth";
import { clientIp, publishLimiter } from "@/lib/ratelimit";
import { recordExplanationPublish } from "@/lib/stats";
import { sourcePath } from "@/lib/sources";

export const maxDuration = 30;

/**
 * BYOM explanations ingest: attach glosses to an existing handoff in place,
 * or create an ephemeral overlay for a deterministic paper. Never writes the
 * shared paper:* cache and never mutates paragraphs or the figure map.
 */
export async function POST(req: NextRequest) {
  if (!isEnabled("BYOM_INGEST")) {
    return apiError(
      503,
      "PUBLISH_DISABLED",
      "Publishing is temporarily disabled on this deployment.",
    );
  }

  if (!isPublishConfigured()) {
    return apiError(
      503,
      "PUBLISH_DISABLED",
      "Publishing is not configured on this deployment.",
    );
  }

  const auth = await authenticatePublisherWithAccounts(req);
  const admin = isAdminRequest(req);
  if (!auth && !admin) {
    await recordExplanationPublish(false);
    return apiError(401, "UNAUTHORIZED", "A valid publisher token is required.");
  }

  if (auth) {
    try {
      if (await overDailyQuota(auth.publisherId)) {
        await recordExplanationPublish(false);
        return apiError(
          429,
          "RATE_LIMITED",
          "Daily quota reached. Please try again tomorrow.",
        );
      }
    } catch {
      // overDailyQuota already handles its own errors.
    }
  }

  if (publishLimiter && auth) {
    try {
      const { success, reset } = await publishLimiter.limit(
        `${auth.publisherId}:${clientIp(req)}`,
      );
      if (!success) {
        await recordExplanationPublish(false);
        return apiError(
          429,
          "RATE_LIMITED",
          "Too many explanation writes. Please wait a minute and try again.",
          undefined,
          {
            "Retry-After": String(
              Math.max(1, Math.ceil((reset - Date.now()) / 1000)),
            ),
          },
        );
      }
    } catch (err) {
      // Never let a limiter outage block a valid write.
      console.warn("Explanations rate limit check failed (allowing request):", err);
    }
  }

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    await recordExplanationPublish(false);
    return apiError(400, "INVALID_JSON", "The request body could not be read.");
  }
  if (Buffer.byteLength(raw) > MAX_GLOSS_BYTES) {
    await recordExplanationPublish(false);
    return apiError(413, "PAYLOAD_TOO_LARGE", "The explanations body is too large.");
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    await recordExplanationPublish(false);
    return apiError(400, "INVALID_JSON", "The request body is not valid JSON.");
  }

  let built;
  try {
    built = buildExplanationsPayload(body);
  } catch (err) {
    if (err instanceof ExplanationsPayloadError) {
      await recordExplanationPublish(false);
      return apiError(err.status, err.code, err.message, err.details);
    }
    console.error("Unexpected explanations validation failure:", err);
    await recordExplanationPublish(false);
    return apiError(400, "INVALID_SCHEMA", "The explanations could not be validated.");
  }

  // Handoff mode: update explanations in place, TTL unchanged.
  if (built.slug) {
    if (!SLUG_PATTERN.test(built.slug)) {
      await recordExplanationPublish(false);
      return apiError(404, "HANDOFF_NOT_FOUND", "That handoff does not exist.");
    }

    let record;
    try {
      record = await getHandoff(built.slug);
    } catch (err) {
      if (err instanceof HandoffStorageError) {
        await recordExplanationPublish(false);
        return apiError(503, "STORAGE_UNAVAILABLE", "The handoff could not be read; retry shortly.");
      }
      throw err;
    }

    if (!record) {
      await recordExplanationPublish(false);
      return apiError(
        410,
        "HANDOFF_EXPIRED",
        "This handoff has expired. Re-run your agent to generate a new link.",
      );
    }

    if (built.arxivId && built.arxivId !== record.arxivId) {
      await recordExplanationPublish(false);
      return apiError(
        422,
        "INVALID_ARXIV_ID",
        "The arxivId does not match this handoff.",
      );
    }

    if (!admin && auth?.publisherId !== record.publisherId) {
      await recordExplanationPublish(false);
      return apiError(403, "FORBIDDEN", "This handoff belongs to another publisher.");
    }

    try {
      const updated = await updateHandoffExplanations(
        built.slug,
        built.explanations,
      );
      if (!updated) {
        await recordExplanationPublish(false);
        return apiError(410, "HANDOFF_EXPIRED", "This handoff has expired.");
      }
      await recordExplanationPublish(true);
      return NextResponse.json(
        {
          slug: updated.slug,
          url: `${sourcePath({ source: "arxiv", id: updated.arxivId })}?h=${updated.slug}`,
          expiresAt: new Date(updated.expiresAt).toISOString(),
          updated: true,
        },
        { status: 200 },
      );
    } catch (err) {
      if (err instanceof HandoffStorageError) {
        console.error("Handoff update failure:", err);
        await recordExplanationPublish(false);
        return apiError(503, "STORAGE_UNAVAILABLE", "The handoff could not be updated; retry shortly.");
      }
      throw err;
    }
  }

  // Overlay mode: create an ephemeral gloss record for an arxivId.
  if (!built.arxivId) {
    await recordExplanationPublish(false);
    return apiError(400, "INVALID_SCHEMA", "Provide either a handoff slug or an arxivId.");
  }

  try {
    const gloss = await createGloss({
      arxivId: built.arxivId,
      publisherId: auth!.publisherId,
      explanations: built.explanations,
      ...(built.client ? { client: built.client } : {}),
    });
    await recordExplanationPublish(true);
    return NextResponse.json(
      {
        slug: gloss.slug,
        url: `${sourcePath({ source: "arxiv", id: gloss.arxivId })}?e=${gloss.slug}`,
        expiresAt: new Date(gloss.expiresAt).toISOString(),
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof GlossStorageError) {
      console.error("Gloss storage failure:", err);
      await recordExplanationPublish(false);
      return apiError(503, "STORAGE_UNAVAILABLE", "The explanations could not be stored; retry shortly.");
    }
    throw err;
  }
}
