import { NextResponse } from "next/server";
import { apiError } from "@/lib/http";
import { getCurrentUser } from "@/lib/supabase";
import {
  issueApiToken,
  listApiTokens,
  revokeApiToken,
} from "@/lib/api-tokens";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

/** List (GET) and issue (POST) publishing credentials; revoke via DELETE. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to manage tokens.", undefined, NO_STORE);
  }
  return NextResponse.json(
    { tokens: await listApiTokens(user.id) },
    { headers: NO_STORE },
  );
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to manage tokens.", undefined, NO_STORE);
  }
  let label = "";
  try {
    const body = (await req.json()) as { label?: unknown };
    if (typeof body?.label === "string") label = body.label;
  } catch {
    // Label is optional.
  }
  const issued = await issueApiToken(user.id, label);
  if (!issued) {
    return apiError(503, "STORAGE_UNAVAILABLE", "Token could not be issued.", undefined, NO_STORE);
  }
  return NextResponse.json(
    { id: issued.id, plainToken: issued.plain, prefix: issued.prefix },
    { status: 201, headers: NO_STORE },
  );
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return apiError(401, "UNAUTHORIZED", "Sign in to manage tokens.", undefined, NO_STORE);
  }
  let body: { id?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return apiError(400, "INVALID_JSON", "The request body is not valid JSON.");
  }
  if (typeof body.id !== "string" || body.id.length === 0) {
    return apiError(400, "INVALID_SCHEMA", "Provide a token id.");
  }
  const ok = await revokeApiToken(user.id, body.id);
  return ok
    ? NextResponse.json({ revoked: true }, { headers: NO_STORE })
    : apiError(503, "STORAGE_UNAVAILABLE", "Token could not be revoked.", undefined, NO_STORE);
}
