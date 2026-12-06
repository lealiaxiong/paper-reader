import { describe, expect, it } from "vitest";
import { isSafeConsentNext, resolveCallbackNext } from "@/lib/oauth-redirect";

describe("oauth callback next validation", () => {
  it("accepts only same-origin consent paths with an authorization_id", () => {
    expect(isSafeConsentNext("/oauth/consent?authorization_id=abc")).toBe(true);
    expect(isSafeConsentNext(null)).toBe(false);
    expect(isSafeConsentNext("")).toBe(false);
    expect(isSafeConsentNext("/account")).toBe(false);
    expect(isSafeConsentNext("/oauth/consent")).toBe(false);
    expect(isSafeConsentNext("/oauth/consent?authorization_id=")).toBe(false);
  });

  it("rejects absolute and protocol-relative URLs (open redirects)", () => {
    expect(isSafeConsentNext("https://evil.example/oauth/consent?authorization_id=abc")).toBe(false);
    expect(isSafeConsentNext("//evil.example/oauth/consent?authorization_id=abc")).toBe(false);
    expect(isSafeConsentNext("/oauth/consent/extra?authorization_id=abc")).toBe(false);
  });

  it("falls back to /account for anything unsafe", () => {
    expect(resolveCallbackNext(null)).toBe("/account");
    expect(resolveCallbackNext("/account")).toBe("/account");
    expect(resolveCallbackNext("/oauth/consent?authorization_id=abc")).toBe(
      "/oauth/consent?authorization_id=abc",
    );
  });
});
