import { NextResponse, type NextRequest } from "next/server";
import { MAX_GLOSS_BYTES } from "@/lib/gloss-payload";
import { apiError } from "@/lib/http";
import { isEnabled } from "@/lib/flags";
import { overDailyQuota } from "@/lib/ratelimit";
import {
  authenticatePublisherWithAccounts,
  isAdminRequest,
  isPublishConfigured,
} from "@/lib/publish-auth";
import { clientIp, publishLimiter } from "@/lib/ratelimit";
import { runExplanationsCore } from "@/lib/explanations-core";
import { recordExplanationPublish } from "@/lib/stats";

export const maxDuration = 30;

/**
 * BYOM explanations ingest: attach glosses to an existing handoff in place,
 * or create an ephemeral overlay for a deterministic paper. Delegates to
 * the shared explanations core (also used by the hosted MCP).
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

  const outcome = await runExplanationsCore(body, {
    publisherId: auth?.publisherId ?? "",
    admin,
  });
  if (!outcome.ok) {
    if (outcome.error.status === 400 && outcome.error.details) {
      return apiError(outcome.error.status, outcome.error.code, outcome.error.message, outcome.error.details);
    }
    return apiError(outcome.error.status, outcome.error.code, outcome.error.message);
  }
  return NextResponse.json(outcome.result, { status: outcome.status });
}
