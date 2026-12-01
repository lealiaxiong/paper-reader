import { NextResponse, type NextRequest } from "next/server";
import {
  ArxivMetadataUnavailableError,
  fetchArxivMetadata,
  metadataMatches,
  type ArxivMetadata,
} from "@/lib/arxiv-metadata";
import {
  HandoffStorageError,
  createHandoff,
  type CreateHandoffResult,
} from "@/lib/handoff";
import {
  MAX_PAYLOAD_BYTES,
  PublishPayloadError,
  buildHandoffPayload,
  type BuiltHandoff,
} from "@/lib/handoff-payload";
import { apiError } from "@/lib/http";
import { isEnabled } from "@/lib/flags";
import { overDailyQuota } from "@/lib/ratelimit";
import { probePaperHtml } from "@/lib/paper";
import {
  authenticatePublisherWithAccounts,
  isPublishConfigured,
} from "@/lib/publish-auth";
import { clientIp, publishLimiter } from "@/lib/ratelimit";
import { sourcePath } from "@/lib/sources";
import { recordByomPublish, recordSanitizeRejection } from "@/lib/stats";

export const maxDuration = 30;

/** BYOM ingest: validate, sanitize, verify, and hand off without caching. */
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
  if (!auth) {
    return apiError(401, "UNAUTHORIZED", "A valid publisher token is required.");
  }

  try {
    if (await overDailyQuota(auth.publisherId)) {
      await recordByomPublish(false);
      return apiError(
        429,
        "RATE_LIMITED",
        "Daily publish quota reached. Please try again tomorrow.",
      );
    }
  } catch {
    // overDailyQuota already logs; never block on quota internals.
  }

  if (publishLimiter) {
    try {
      const { success, reset } = await publishLimiter.limit(
        `${auth.publisherId}:${clientIp(req)}`,
      );
      if (!success) {
        await recordByomPublish(false);
        return apiError(
          429,
          "RATE_LIMITED",
          "Too many publishes. Please wait a minute and try again.",
          undefined,
          {
            "Retry-After": String(
              Math.max(1, Math.ceil((reset - Date.now()) / 1000)),
            ),
          },
        );
      }
    } catch (err) {
      // Never let a limiter outage block a valid publish.
      console.warn("Publish rate limit check failed (allowing request):", err);
    }
  }

  const declaredLength = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PAYLOAD_BYTES) {
    await recordByomPublish(false);
    return apiError(413, "PAYLOAD_TOO_LARGE", "The payload is too large.");
  }

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    await recordByomPublish(false);
    return apiError(400, "INVALID_JSON", "The request body could not be read.");
  }
  if (Buffer.byteLength(raw) > MAX_PAYLOAD_BYTES) {
    await recordByomPublish(false);
    return apiError(413, "PAYLOAD_TOO_LARGE", "The payload is too large.");
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    await recordByomPublish(false);
    return apiError(400, "INVALID_JSON", "The request body is not valid JSON.");
  }

  let built: BuiltHandoff;
  try {
    built = buildHandoffPayload(body);
  } catch (err) {
    if (err instanceof PublishPayloadError) {
      await recordByomPublish(false);
      await recordSanitizeRejection();
      return apiError(err.status, err.code, err.message, err.details);
    }
    console.error("Unexpected publish validation failure:", err);
    await recordByomPublish(false);
    return apiError(400, "INVALID_SCHEMA", "The payload could not be validated.");
  }

  const probe = await probePaperHtml(built.arxivId);
  if (probe.available) {
    await recordByomPublish(false);
    return apiError(
      409,
      "HTML_AVAILABLE",
      "This paper already has a deterministic HTML reader; use that instead.",
      {
        url: sourcePath({ source: "arxiv", id: built.arxivId }),
        source: probe.provider,
      },
    );
  }

  let metadata: ArxivMetadata | null;
  try {
    metadata = await fetchArxivMetadata(built.arxivId);
  } catch (err) {
    if (err instanceof ArxivMetadataUnavailableError) {
      await recordByomPublish(false);
      return apiError(
        503,
        "METADATA_UNAVAILABLE",
        "arXiv metadata is temporarily unavailable; retry shortly.",
      );
    }
    throw err;
  }

  if (!metadata) {
    await recordByomPublish(false);
    return apiError(
      422,
      "ARXIV_METADATA_MISMATCH",
      "No arXiv metadata was found for this ID.",
    );
  }

  const match = metadataMatches(
    { title: built.title, authors: built.authors },
    metadata,
  );
  if (!match.ok) {
    await recordByomPublish(false);
    return apiError(
      422,
      "ARXIV_METADATA_MISMATCH",
      match.reason === "title"
        ? "The title does not match the arXiv record."
        : "The authors do not match the arXiv record.",
      {
        field: match.reason,
        expected: { title: metadata.title, authors: metadata.authors },
      },
    );
  }

  let result: CreateHandoffResult;
  try {
    result = await createHandoff({
      arxivId: built.arxivId,
      publisherId: auth.publisherId,
      payload: built.payload,
      client: built.client,
    });
  } catch (err) {
    if (err instanceof HandoffStorageError) {
      console.error("Handoff storage failure:", err);
      await recordByomPublish(false);
      return apiError(
        503,
        "STORAGE_UNAVAILABLE",
        "The handoff could not be stored; retry shortly.",
      );
    }
    throw err;
  }

  await recordByomPublish(true);
  // M7a: account-issued publishers also keep a durable, owner-scoped copy.
  // The ephemeral handoff above stays the anonymous/share path; the library
  // entry is what survives expiry. Failures here never block the handoff.
  let libraryUrl: string | null = null;
  if (auth.publisherId.startsWith("user:")) {
    try {
      const { upsertByomEntry } = await import("@/lib/byom-library");
      const entry = await upsertByomEntry({
        ownerId: auth.publisherId.slice("user:".length),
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
  return NextResponse.json(
    {
      slug: result.record.slug,
      url: `${sourcePath({ source: "arxiv", id: built.arxivId })}?h=${result.record.slug}`,
      expiresAt: new Date(result.record.expiresAt).toISOString(),
      deduped: result.deduped,
      ...(libraryUrl ? { libraryUrl } : {}),
    },
    { status: result.deduped ? 200 : 201 },
  );
}
