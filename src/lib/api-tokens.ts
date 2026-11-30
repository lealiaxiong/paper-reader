import { createHash, randomBytes } from "node:crypto";
import { createServiceClient } from "./supabase";

/**
 * Per-user publishing credentials (M6). Only SHA-256 hashes are stored;
 * the plain token is shown once at issue time. Verification goes through
 * the service-role client (bypasses RLS) and only honors active tokens.
 */

export interface IssuedToken {
  id: string;
  plain: string;
  prefix: string;
}

export function hashApiToken(plain: string): string {
  return createHash("sha256").update(plain).digest("hex");
}

export function mintApiToken(): { plain: string; prefix: string } {
  const plain = `pr_${randomBytes(32).toString("base64url")}`;
  return { plain, prefix: plain.slice(0, 8) };
}

export async function issueApiToken(
  userId: string,
  label = "",
): Promise<IssuedToken | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const { plain, prefix } = mintApiToken();
  const { data, error } = await supabase
    .from("api_tokens")
    .insert({
      user_id: userId,
      token_hash: hashApiToken(plain),
      token_prefix: prefix,
      label: label.slice(0, 80),
    })
    .select("id")
    .single();
  if (error || !data) return null;
  return { id: data.id as string, plain, prefix };
}

export async function listApiTokens(userId: string) {
  const supabase = createServiceClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("api_tokens")
    .select("id, token_prefix, label, created_at, last_used_at, revoked_at")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  return data ?? [];
}

export async function revokeApiToken(
  userId: string,
  tokenId: string,
): Promise<boolean> {
  const supabase = createServiceClient();
  if (!supabase) return false;
  const { error } = await supabase
    .from("api_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", tokenId)
    .eq("user_id", userId);
  return !error;
}

/** Resolve a plain token to its owning user id, or null when unknown/revoked. */
export async function verifyApiToken(
  plain: string,
): Promise<{ userId: string } | null> {
  const supabase = createServiceClient();
  if (!supabase) {
    console.warn(
      "[api-tokens] verify: service client unavailable (URL/anon/service env missing)",
    );
    return null;
  }
  const { data } = await supabase
    .from("api_tokens")
    .select("id, user_id")
    .eq("token_hash", hashApiToken(plain))
    .is("revoked_at", null)
    .maybeSingle();
  if (!data) {
    console.warn(
      "[api-tokens] verify: no active row for token prefix",
      plain.slice(0, 8),
    );
    return null;
  }
  // Best-effort usage tracking; never blocks verification.
  void supabase
    .from("api_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id);
  return { userId: data.user_id as string };
}
