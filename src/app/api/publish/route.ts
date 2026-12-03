import { type NextRequest } from "next/server";
import { MAX_PAYLOAD_BYTES } from "@/lib/handoff-payload";
import { apiError } from "@/lib/http";
import { isEnabled } from "@/lib/flags";
import { overDailyQuota } from "@/lib/ratelimit";
import {
  authenticatePublisherWithAccounts,
  isPublishConfigured,
} from "@/lib/publish-auth";
import { clientIp, publishLimiter } from "@/lib/ratelimit";
import { recordByomPublish } from "@/lib/stats";
import { runPublishCore, toPublishResponse } from "@/lib/publish-core";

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

  return toPublishResponse(await runPublishCore(body, auth.publisherId));
}
