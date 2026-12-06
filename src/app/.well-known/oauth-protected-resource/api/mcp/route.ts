import { NextResponse, type NextRequest } from "next/server";
import { buildProtectedResourceMetadata } from "@/lib/resource-metadata";

/**
 * RFC 9728 protected-resource metadata (path-inserted form, M10c). Clients
 * differ on whether they try the root form or the path-inserted form first,
 * so both URLs serve the same document.
 */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  return NextResponse.json(buildProtectedResourceMetadata(origin), {
    headers: {
      "Cache-Control": "public, max-age=3600",
    },
  });
}
