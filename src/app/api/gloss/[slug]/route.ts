import { NextResponse, type NextRequest } from "next/server";
import { getGloss, GlossStorageError, SLUG_PATTERN } from "@/lib/gloss";
import { apiError } from "@/lib/http";
import { recordGlossExpired, recordGlossHit } from "@/lib/stats";

type RouteContext = {
  params: Promise<{ slug: string }>;
};

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Capability-only read: the unguessable slug is the secret. */
export async function GET(
  _req: NextRequest,
  { params }: RouteContext,
): Promise<NextResponse> {
  const { slug } = await params;
  if (!SLUG_PATTERN.test(slug)) {
    return apiError(
      404,
      "GLOSS_NOT_FOUND",
      "Those explanations do not exist.",
      undefined,
      NO_STORE,
    );
  }

  let record;
  try {
    record = await getGloss(slug);
  } catch (err) {
    if (err instanceof GlossStorageError) {
      console.error("Gloss read failure:", err);
      return apiError(
        503,
        "STORAGE_UNAVAILABLE",
        "The explanations could not be read; retry shortly.",
        undefined,
        NO_STORE,
      );
    }
    throw err;
  }

  if (!record) {
    await recordGlossExpired();
    return apiError(
      410,
      "GLOSS_EXPIRED",
      "Those explanations have expired. The paper itself is unaffected.",
      undefined,
      NO_STORE,
    );
  }

  await recordGlossHit();
  return NextResponse.json(
    {
      explanations: record.explanations,
      arxivId: record.arxivId,
      expiresAt: new Date(record.expiresAt).toISOString(),
      createdAt: new Date(record.createdAt).toISOString(),
      ...(record.client ? { client: record.client } : {}),
    },
    { headers: NO_STORE },
  );
}
