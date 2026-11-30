import { afterEach, describe, expect, it } from "vitest";
import { isAuthConfigured } from "@/lib/supabase";
import { hashApiToken, mintApiToken } from "@/lib/api-tokens";
import { isPublishConfigured } from "@/lib/publish-auth";
import { recordHistory } from "@/lib/history";
import { verifyApiToken } from "@/lib/api-tokens";

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.PUBLISH_TOKENS;
});

describe("auth gating", () => {
  it("is anonymous-only without Supabase env", () => {
    expect(isAuthConfigured({})).toBe(false);
    expect(isPublishConfigured()).toBe(false);
  });

  it("counts Supabase as configured for publishing when env is set", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
    expect(isAuthConfigured()).toBe(true);
    expect(isPublishConfigured()).toBe(true);
  });
});

describe("api token helpers", () => {
  it("hashes stably and mints prefixed tokens", () => {
    expect(hashApiToken("pr_abc")).toBe(hashApiToken("pr_abc"));
    expect(hashApiToken("pr_abc")).not.toBe("pr_abc");
    const minted = mintApiToken();
    expect(minted.plain.startsWith("pr_")).toBe(true);
    expect(minted.prefix).toBe(minted.plain.slice(0, 8));
  });

  it("verify/report paths are inert without env", async () => {
    await expect(recordHistory("user-1", { source: "arxiv", paperId: "2401.01234", title: "T" })).resolves.toBeUndefined();
    await expect(verifyApiToken("pr_whatever")).resolves.toBeNull();
  });
});
