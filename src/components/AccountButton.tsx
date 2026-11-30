"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * Header sign-in/account CTA (M6). Hidden entirely when accounts are not
 * configured, so anonymous-only deploys render byte-identical headers.
 */
export default function AccountButton() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  // Client-side env check mirrors the server gate (NEXT_PUBLIC_* are baked
  // into the bundle at build time).
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/account", {
          headers: { Accept: "application/json" },
        });
        if (!cancelled) setSignedIn(res.ok);
      } catch {
        if (!cancelled) setSignedIn(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [configured]);

  if (!configured || signedIn === null) return null;

  const label = signedIn ? "Account" : "Sign in";
  return (
    <Link
      href="/account"
      aria-label={signedIn ? "Open your account" : "Sign in"}
      title={signedIn ? "Your history and agent key" : "Sign in for history and your agent key"}
      className="flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised text-xs font-medium text-muted transition-colors hover:border-border-strong hover:text-foreground sm:w-auto sm:px-3"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
      </svg>
      <span className="sr-only sm:not-sr-only">{label}</span>
    </Link>
  );
}
