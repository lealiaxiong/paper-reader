/**
 * Safe `next` handling for the auth callback (M10c). When an unsigned user
 * hits the OAuth consent page, we send them through GitHub and must return
 * them to the exact consent request afterwards. The value travels as a
 * query parameter on `/auth/callback?next=…`, so it is attacker-controlled
 * input and must be strictly validated against an allowlist — never echoed
 * as an arbitrary redirect URL.
 */

export function isSafeConsentNext(next: string | null): boolean {
  if (!next) return false;
  // Same-origin relative path only; reject absolute URLs and protocol-relative URLs.
  if (!next.startsWith("/oauth/consent")) return false;
  if (next.startsWith("//")) return false;
  let parsed: URL;
  try {
    parsed = new URL(next, "https://placeholder.local");
  } catch {
    return false;
  }
  if (parsed.origin !== "https://placeholder.local") return false;
  if (parsed.pathname !== "/oauth/consent") return false;
  const authorizationId = parsed.searchParams.get("authorization_id");
  return typeof authorizationId === "string" && authorizationId.length > 0;
}

/** Fallback destination for the auth callback. */
export const DEFAULT_CALLBACK_PATH = "/account";

/** Resolve the post-sign-in destination, defaulting to the account page. */
export function resolveCallbackNext(next: string | null): string {
  return isSafeConsentNext(next) ? (next as string) : DEFAULT_CALLBACK_PATH;
}
