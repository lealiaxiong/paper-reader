import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  buildProtectedResourceMetadata,
  mcpResourceUrl,
  protectedResourceMetadataUrl,
  wwwAuthenticateChallenge,
} from "@/lib/resource-metadata";
import { GET as prmRootGet } from "@/app/.well-known/oauth-protected-resource/route";
import { GET as prmPathGet } from "@/app/.well-known/oauth-protected-resource/api/mcp/route";

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
});

describe("protected resource metadata (RFC 9728)", () => {
  it("points resource at the MCP endpoint and issuer at Supabase", () => {
    const doc = buildProtectedResourceMetadata("https://example.com", {
      NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co/auth/v1/",
    });
    expect(doc.resource).toBe("https://example.com/api/mcp");
    expect(doc.authorization_servers).toEqual([
      "https://abc.supabase.co/auth/v1",
    ]);
    expect(doc.scopes_supported).toContain("openid");
  });

  it("appends /auth/v1 to a bare project origin", () => {
    const doc = buildProtectedResourceMetadata("https://example.com", {
      NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
    });
    expect(doc.authorization_servers).toEqual([
      "https://abc.supabase.co/auth/v1",
    ]);
  });

  it("omits empty issuers when Supabase is not configured", () => {
    const doc = buildProtectedResourceMetadata("https://example.com", {});
    expect(doc.resource).toBe("https://example.com/api/mcp");
    expect(doc.authorization_servers).toEqual([]);
  });

  it("builds the protected-resource metadata URL", () => {
    expect(protectedResourceMetadataUrl("https://example.com/")).toBe(
      "https://example.com/.well-known/oauth-protected-resource",
    );
    expect(mcpResourceUrl("https://example.com")).toBe(
      "https://example.com/api/mcp",
    );
  });

  it("renders the WWW-Authenticate challenge", () => {
    expect(wwwAuthenticateChallenge("https://example.com", false)).toBe(
      'Bearer resource_metadata="https://example.com/.well-known/oauth-protected-resource"',
    );
    expect(wwwAuthenticateChallenge("https://example.com", true)).toBe(
      'Bearer error="invalid_token", resource_metadata="https://example.com/.well-known/oauth-protected-resource"',
    );
  });
});

describe("well-known routes", () => {
  it("serves the same document at root and path forms", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co/auth/v1";
    const root = await prmRootGet(
      new NextRequest("https://paper-reader.example/.well-known/oauth-protected-resource"),
    );
    const nested = await prmPathGet(
      new NextRequest("https://paper-reader.example/.well-known/oauth-protected-resource/api/mcp"),
    );
    expect(root.status).toBe(200);
    expect(nested.status).toBe(200);
    const rootBody = (await root.json()) as Record<string, unknown>;
    const nestedBody = (await nested.json()) as Record<string, unknown>;
    expect(rootBody).toEqual(nestedBody);
    expect(rootBody.resource).toBe("https://paper-reader.example/api/mcp");
    expect(rootBody.authorization_servers).toEqual([
      "https://abc.supabase.co/auth/v1",
    ]);
    expect(root.headers.get("Cache-Control")).toContain("max-age=3600");
    expect(nested.headers.get("Cache-Control")).toContain("max-age=3600");
  });
});
