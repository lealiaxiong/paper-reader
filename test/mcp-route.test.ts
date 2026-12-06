import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/mcp/route";

describe("hosted MCP route", () => {
  it("requires identity (no token → 401 JSON-RPC surface)", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      }),
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("UNAUTHORIZED");
    const challenge = res.headers.get("WWW-Authenticate");
    expect(challenge).toContain('resource_metadata="http://localhost/.well-known/oauth-protected-resource"');
    expect(challenge).not.toContain("invalid_token");
  });

  it("marks an invalid Bearer as invalid_token so clients re-authenticate", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer not-a-real-token",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      }),
    );
    expect(res.status).toBe(401);
    const challenge = res.headers.get("WWW-Authenticate");
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain('resource_metadata="http://localhost/.well-known/oauth-protected-resource"');
  });
});
