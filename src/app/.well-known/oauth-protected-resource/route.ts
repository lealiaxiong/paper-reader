import { NextResponse, type NextRequest } from "next/server";
import { buildProtectedResourceMetadata } from "@/lib/resource-metadata";

/**
 * RFC 9728 protected-resource metadata (root form, M10c). MCP clients fetch
 * this to discover the OAuth authorization server before prompting the user.
 */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  return NextResponse.json(buildProtectedResourceMetadata(origin), {
    headers: {
      "Cache-Control": "public, max-age=3600",
    },
  });
}
