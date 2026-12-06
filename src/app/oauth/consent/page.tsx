"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { isRedirectUriAllowed } from "@/lib/oauth-host-check";

type ConsentDetails = {
  authorization_id: string;
  redirect_uri: string;
  client: { id: string; name: string; uri: string; logo_uri: string };
  scope: string;
};

function brandName(details: ConsentDetails): string {
  return details.client.name || "the requesting app";
}

function ConsentContent() {
  const searchParams = useSearchParams();
  const authorizationId = searchParams.get("authorization_id");
  const [details, setDetails] = useState<ConsentDetails | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const missing = !authorizationId;

  useEffect(() => {
    if (missing || !authorizationId) return;
    (async () => {
      try {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!url || !anonKey) throw new Error("Accounts are not configured on this deployment yet.");
        const supabase = createBrowserClient(url, anonKey);
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData.session) {
          setNeedsSignIn(true);
          setLoading(false);
          return;
        }
        const { data, error: err } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
        if (err) throw err;
        if (!data) throw new Error("Could not load the authorization request.");
        if ("authorization_id" in data) {
          setDetails(data as ConsentDetails);
          setLoading(false);
        } else {
          window.location.assign((data as { redirect_url: string }).redirect_url);
        }
      } catch (e) {
        setLoading(false);
        setError(e instanceof Error ? e.message : "Could not load the authorization request.");
      }
    })();
  }, [authorizationId, missing]);

  async function signInGithub() {
    if (!authorizationId) return;
    setError(null);
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!url || !anonKey) throw new Error("Accounts are not configured on this deployment yet.");
      const supabase = createBrowserClient(url, anonKey);
      const next = `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`;
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (err) setError(err.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    }
  }

  async function decide(action: "approve" | "deny") {
    if (!authorizationId) return;
    // Host gate: never send the user to an unrecognized redirect URI, even
    // to deny — the redirect itself would leak the error/state to an
    // attacker host. Blocked requests can only close the tab.
    if (details && !isRedirectUriAllowed(details.redirect_uri)) {
      setError("This authorization request was blocked. The requesting app redirects to an unrecognized address.");
      return;
    }
    setDeciding(action);
    setError(null);
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!url || !anonKey) throw new Error("Accounts are not configured on this deployment yet.");
      const supabase = createBrowserClient(url, anonKey);
      const method = action === "approve" ? supabase.auth.oauth.approveAuthorization : supabase.auth.oauth.denyAuthorization;
      const { data, error: err } = await method(authorizationId, { skipBrowserRedirect: true });
      if (err) throw err;
      if (!data) throw new Error("Could not complete the authorization request.");
      window.location.assign((data as { redirect_url: string }).redirect_url);
    } catch (e) {
      setDeciding(null);
      setError(e instanceof Error ? e.message : "Could not complete the authorization request.");
    }
  }

  return (
    <main className="mx-auto w-full max-w-[640px] px-4 pb-16 pt-10 sm:px-6">
      <Link href="/" className="text-xs text-subtle hover:text-foreground">← Paper Reader</Link>
      <h1 className="mt-4 font-reading text-3xl font-semibold">Connect to Paper Reader</h1>
      <section className="mt-8 rounded-xl border border-border bg-surface p-5">
        {missing && <p className="text-sm text-muted">Missing authorization request. Please start again from Claude.</p>}
        {!missing && loading && <p className="text-sm text-muted">Loading the authorization request…</p>}

        {!missing && !loading && needsSignIn && (
          <>
            <h2 className="font-sans text-base font-semibold">Sign in to continue</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Sign in with GitHub to review what {details ? brandName(details) : "the requesting app"} is asking for.
              You will return here to allow or deny access.
            </p>
            <button
              type="button"
              onClick={signInGithub}
              className="mt-4 w-full rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white"
            >
              Sign in with GitHub
            </button>
          </>
        )}

        {!missing && !loading && details && !isRedirectUriAllowed(details.redirect_uri) && (
          <>
            <h2 className="font-sans text-base font-semibold">Authorization blocked</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {brandName(details)} is asking to redirect to an unrecognized address, which is not an allowed Paper
              Reader connector. For safety, Paper Reader will not continue this request.
            </p>
            <dl className="mt-4 space-y-2 text-sm">
              <div>
                <dt className="text-xs text-subtle">Requested scopes</dt>
                <dd className="font-mono text-xs">{details.scope}</dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Redirects back to</dt>
                <dd className="font-mono text-xs break-all">{details.redirect_uri}</dd>
              </div>
            </dl>
            <p className="mt-4 text-sm text-muted">
              If this looks like a mistake, close this tab and reconnect Paper Reader from Claude.
            </p>
          </>
        )}

        {!missing && !loading && details && isRedirectUriAllowed(details.redirect_uri) && (
          <>
            <h2 className="font-sans text-base font-semibold">Allow {brandName(details)} to act as you?</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              With this permission, {brandName(details)} can publish papers and figure explanations to Paper Reader on
              your behalf. You can revoke access any time from your Paper Reader account.
            </p>
            <dl className="mt-4 space-y-2 text-sm">
              <div>
                <dt className="text-xs text-subtle">Requested scopes</dt>
                <dd className="font-mono text-xs">{details.scope}</dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Redirects back to</dt>
                <dd className="font-mono text-xs break-all">{details.redirect_uri}</dd>
              </div>
            </dl>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => decide("approve")}
                disabled={deciding !== null}
                className="flex-1 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {deciding === "approve" ? "Allowing…" : "Allow"}
              </button>
              <button
                type="button"
                onClick={() => decide("deny")}
                disabled={deciding !== null}
                className="flex-1 rounded-lg border border-border px-4 py-2 text-sm disabled:opacity-50"
              >
                {deciding === "deny" ? "Denying…" : "Deny"}
              </button>
            </div>
          </>
        )}

        {!missing && !loading && !details && !needsSignIn && error && <p className="text-sm text-muted">{error}</p>}
        {error && (details || needsSignIn) && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </section>
    </main>
  );
}

export default function ConsentPage() {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-[640px] px-4 pb-16 pt-10"><p className="text-sm text-muted">Loading…</p></main>}>
      <ConsentContent />
    </Suspense>
  );
}
