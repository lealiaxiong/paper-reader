"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import Link from "next/link";

type OAuthGrantView = {
  client: { id: string; name: string; uri: string; logo_uri: string };
  scopes: string[];
  granted_at: string;
};

export default function AccountPage() {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [tokens, setTokens] = useState<
    { id: string; token_prefix: string; label: string; created_at: string }[]
  >([]);
  const [plainToken, setPlainToken] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [grants, setGrants] = useState<OAuthGrantView[]>([]);
  const [grantsError, setGrantsError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/account", { headers: { Accept: "application/json" } });
      if (!res.ok) return;
      const body = (await res.json()) as { email?: string };
      setUserEmail(body.email ?? null);
      loadTokens();
      loadGrants();
    })();
  }, []);

  async function loadTokens() {
    const res = await fetch("/api/tokens", { headers: { Accept: "application/json" } });
    if (res.ok) {
      const body = (await res.json()) as {
        tokens: { id: string; token_prefix: string; label: string; created_at: string }[];
      };
      setTokens(body.tokens ?? []);
    }
  }

  async function loadGrants() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) return;
    const supabase = createBrowserClient(url, anonKey);
    const { data, error: err } = await supabase.auth.oauth.listGrants();
    if (err) {
      setGrantsError(err.message);
      setGrants([]);
      return;
    }
    setGrantsError(null);
    setGrants((data ?? []) as OAuthGrantView[]);
  }

  async function revokeGrant(clientId: string) {
    setRevokingId(clientId);
    setGrantsError(null);
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!url || !anonKey) throw new Error("Accounts are not configured on this deployment yet.");
      const supabase = createBrowserClient(url, anonKey);
      const { error: err } = await supabase.auth.oauth.revokeGrant({ clientId });
      if (err) throw err;
      await loadGrants();
    } catch (err) {
      setGrantsError(err instanceof Error ? err.message : "Could not revoke the connection.");
    } finally {
      setRevokingId(null);
    }
  }

  async function signInGithub() {
    setError(null);
    setSending(true);
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!url || !anonKey) {
        throw new Error("Accounts are not configured on this deployment yet.");
      }
      const supabase = createBrowserClient(url, anonKey);
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (err) setError(err.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setSending(false);
    }
  }

  async function signOut() {
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL as string,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
    );
    await supabase.auth.signOut();
    window.location.reload();
  }

  async function issueToken() {
    const res = await fetch("/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label }),
    });
    const body = (await res.json()) as { plainToken?: string; error?: unknown };
    if (body.plainToken) {
      setPlainToken(body.plainToken);
      setLabel("");
      loadTokens();
    }
  }

  async function revokeToken(id: string) {
    await fetch("/api/tokens", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    loadTokens();
  }

  async function deleteAccount() {
    if (!window.confirm("Delete your account, history, and tokens?")) return;
    await fetch("/api/account", { method: "DELETE" });
    router.push("/");
  }

  return (
    <main className="mx-auto w-full max-w-[760px] px-4 pb-16 pt-10 sm:px-6">
      <Link href="/" className="text-xs text-subtle hover:text-foreground">← Paper Reader</Link>
      <h1 className="mt-4 font-reading text-3xl font-semibold">Account</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        Sign in to save your reading history and get a key your agent can use to
        add papers for you. Public papers are free to read either way.
      </p>

      {!userEmail && (
        <section className="mt-8 rounded-xl border border-border bg-surface p-5">
          <h2 className="font-sans text-base font-semibold">Sign in</h2>
          <button
            type="button"
            onClick={signInGithub}
            disabled={sending}
            className="mt-4 w-full rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {sending ? "Redirecting…" : "Sign in with GitHub"}
          </button>
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        </section>
      )}

      {userEmail && (
        <>
          <section className="mt-8 rounded-xl border border-border bg-surface p-5">
            <h2 className="font-sans text-base font-semibold">Signed in as {userEmail}</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href="/account/history" className="rounded-lg border border-border px-3 py-2 text-sm">
                Reading history
              </Link>
              <Link href="/account/library" className="rounded-lg border border-border px-3 py-2 text-sm">
                Your library
              </Link>
              <button type="button" onClick={signOut} className="rounded-lg border border-border px-3 py-2 text-sm">
                Sign out
              </button>
            </div>
          </section>

          <section className="mt-6 rounded-xl border border-border bg-surface p-5">
            <h2 className="font-sans text-base font-semibold">Your agent key</h2>
            <p className="mt-1 text-sm text-muted">
              Use this as PAPER_READER_TOKEN in your agent to publish papers and
              explanations. Shown once.
            </p>
            {plainToken && (
              <p className="mt-3 break-all rounded-lg bg-background px-3 py-2 font-mono text-xs">
                {plainToken}
              </p>
            )}
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Label (e.g. laptop)"
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <button type="button" onClick={issueToken} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white">
                Create agent key
              </button>
            </div>
            <ul className="mt-4 space-y-2">
              {tokens.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <span className="font-mono text-xs">{t.token_prefix}…</span>
                    {t.label ? ` — ${t.label}` : ""} ·{" "}
                    <span className="text-xs text-subtle">{new Date(t.created_at).toLocaleDateString()}</span>
                  </span>
                  <button type="button" onClick={() => revokeToken(t.id)} className="text-xs text-accent underline">
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-6 rounded-xl border border-border bg-surface p-5">
            <h2 className="font-sans text-base font-semibold">Connected apps</h2>
            <p className="mt-1 text-sm text-muted">
              Apps you authorized through sign-in, such as Claude web. Revoking stops their access to Paper Reader on
              your behalf.
            </p>
            {grantsError && <p className="mt-3 text-xs text-muted">{grantsError}</p>}
            {!grantsError && grants.length === 0 && (
              <p className="mt-3 text-sm text-muted">No connected apps yet. Connect Paper Reader to Claude web and it will appear here.</p>
            )}
            <ul className="mt-4 space-y-3">
              {grants.map((g) => (
                <li key={g.client.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <span className="font-medium">{g.client.name || "Connected app"}</span>
                    <span className="block text-xs text-subtle">
                      {g.scopes.join(" ") || "—"} · {new Date(g.granted_at).toLocaleDateString()}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => revokeGrant(g.client.id)}
                    disabled={revokingId === g.client.id}
                    className="shrink-0 text-xs text-accent underline disabled:opacity-50"
                  >
                    {revokingId === g.client.id ? "Revoking…" : "Revoke"}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-6 rounded-xl border border-red-200 bg-surface p-5">
            <h2 className="font-sans text-base font-semibold text-red-700">Danger zone</h2>
            <button type="button" onClick={deleteAccount} className="mt-2 rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700">
              Delete account and all data
            </button>
          </section>
        </>
      )}
    </main>
  );
}
