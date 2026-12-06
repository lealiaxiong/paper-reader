/**
 * Redirect-URI host allowlist for the OAuth consent page (M10c).
 *
 * With dynamic client registration (DCR) enabled, anyone can register an
 * OAuth client with an arbitrary `redirect_uri`. A phishing client can use a
 * legitimate-sounding `client_name` while redirecting to an attacker host —
 * the consent page is the only place to catch that before a grant is issued.
 *
 * Hosted Claude apps (claude.ai web, Desktop, mobile, Cowork) all use
 * `https://claude.ai/api/mcp/auth_callback`; `claude.com` is accepted as an
 * alias. The operator can replace this list via
 * `NEXT_PUBLIC_OAUTH_ALLOWED_REDIRECT_HOSTS` (comma-separated hostnames).
 *
 * Loopback (`http://localhost`, `http://127.0.0.1`) is always allowed over
 * plain HTTP for local testing — a loopback redirect can only land on the
 * victim's own machine, so it is not a phishing sink.
 */

export const DEFAULT_ALLOWED_REDIRECT_HOSTS = ["claude.ai", "claude.com"];

export function parseAllowedHosts(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function resolveAllowedHosts(
  env: Partial<NodeJS.ProcessEnv> = process.env,
): string[] {
  const override = parseAllowedHosts(env.NEXT_PUBLIC_OAUTH_ALLOWED_REDIRECT_HOSTS);
  return override.length > 0 ? override : [...DEFAULT_ALLOWED_REDIRECT_HOSTS];
}

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export function isRedirectUriAllowed(
  redirectUri: string,
  allowedHosts: string[] = resolveAllowedHosts(),
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    return false;
  }
  if (isLoopback(parsed.hostname)) {
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  return allowedHosts.some((allowed) => allowed.toLowerCase() === host);
}
