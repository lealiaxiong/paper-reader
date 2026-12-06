import { describe, expect, it } from "vitest";
import {
  isRedirectUriAllowed,
  parseAllowedHosts,
  resolveAllowedHosts,
} from "@/lib/oauth-host-check";

describe("oauth redirect host allowlist", () => {
  it("defaults to claude.ai and claude.com over https", () => {
    expect(isRedirectUriAllowed("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isRedirectUriAllowed("https://claude.com/api/mcp/auth_callback")).toBe(true);
    expect(isRedirectUriAllowed("https://CLAUDE.AI/api/mcp/auth_callback")).toBe(true);
  });

  it("rejects lookalike and attacker hosts", () => {
    expect(isRedirectUriAllowed("https://paper-reader.example/api/mcp/auth_callback")).toBe(false);
    expect(isRedirectUriAllowed("https://claude.ai.evil.example/callback")).toBe(false);
    expect(isRedirectUriAllowed("https://evil-claude.ai/callback")).toBe(false);
    expect(isRedirectUriAllowed("https://sub.claude.ai/callback")).toBe(false);
  });

  it("requires https except for loopback", () => {
    expect(isRedirectUriAllowed("http://claude.ai/callback")).toBe(false);
    expect(isRedirectUriAllowed("http://localhost:3000/oauth/callback")).toBe(true);
    expect(isRedirectUriAllowed("http://127.0.0.1:5173/callback")).toBe(true);
    expect(isRedirectUriAllowed("https://localhost:3000/callback")).toBe(true);
  });

  it("rejects invalid or non-http URIs", () => {
    expect(isRedirectUriAllowed("not a url")).toBe(false);
    expect(isRedirectUriAllowed("javascript:alert(1)")).toBe(false);
    expect(isRedirectUriAllowed("")).toBe(false);
  });

  it("supports operator override via env", () => {
    expect(parseAllowedHosts("Claude.AI, example.com ")).toEqual(["claude.ai", "example.com"]);
    expect(resolveAllowedHosts({})).toEqual(["claude.ai", "claude.com"]);
    expect(
      resolveAllowedHosts({ NEXT_PUBLIC_OAUTH_ALLOWED_REDIRECT_HOSTS: "example.com" }),
    ).toEqual(["example.com"]);
    expect(isRedirectUriAllowed("https://example.com/callback", ["example.com"])).toBe(true);
    expect(isRedirectUriAllowed("https://claude.ai/callback", ["example.com"])).toBe(false);
  });
});
