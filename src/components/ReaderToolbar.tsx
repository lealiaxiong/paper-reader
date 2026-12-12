"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  sourceCitation,
  sourceExternalUrl,
  sourceLabel,
} from "@/lib/sources";
import type { ReaderPayload } from "@/lib/types";
import BrandButton from "./Brand";
import Pill from "./Pill";
import ThemeToggle from "./ThemeToggle";
import UrlBar from "./UrlBar";
import AccountButton from "./AccountButton";

type Props = {
  data: ReaderPayload;
  url: string;
  onUrlChange: (value: string) => void;
  onSubmit: (value?: string) => boolean | void;
  loading: boolean;
  error: string | null;
  onHome: () => void;
  handoffExpiresAt?: string | null;
  handoffCreatedAt?: string | null;
  client?: { name?: string; model?: string; skillVersion?: string } | null;
  library?: boolean;
  libraryOwned?: boolean;
  signedIn?: boolean | null;
  onForkLibrary?: () => void;
  onDeleteLibrary?: () => void;
  pdfOpen?: boolean;
  onTogglePdf?: () => void;
};

/**
 * Reading-mode header. Keeps the paper title and arXiv ID visible while a
 * compact "Open another" popover holds the URL form.
 */
export default function ReaderToolbar({
  data,
  url,
  onUrlChange,
  onSubmit,
  loading,
  error,
  onHome,
  handoffExpiresAt,
  handoffCreatedAt,
  client,
  library,
  libraryOwned,
  signedIn,
  onForkLibrary,
  onDeleteLibrary,
  pdfOpen,
  onTogglePdf,
}: Props) {
  const [open, setOpen] = useState(false);
  const [byomOpen, setByomOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const tocButtonRef = useRef<HTMLButtonElement>(null);
  const tocPanelRef = useRef<HTMLDivElement>(null);
  const byomButtonRef = useRef<HTMLButtonElement>(null);
  const byomPanelRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const paperRef = { source: data.source, id: data.sourceId };
  const isByom = data.provenance === "byom" || library;
  const tocSections = data.sections ?? [];
  const showToc = tocSections.length >= 2;
  const hasReferences = Boolean(data.bibliography?.length);
  const accountsConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  const scrollToAnchor = (anchor: string) => {
    document
      .getElementById(anchor)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTocOpen(false);
  };
  const modelLabel = client?.model?.trim() || client?.name?.trim() || null;
  const expiryLabel = handoffExpiresAt
    ? `${new Date(handoffExpiresAt).toISOString().replace("T", " ").slice(0, 16)} UTC`
    : null;
  const createdLabel = handoffCreatedAt
    ? `${new Date(handoffCreatedAt).toISOString().replace("T", " ").slice(0, 16)} UTC`
    : null;
  const byomDetails = [
    createdLabel ? `Published ${createdLabel}` : null,
    expiryLabel ? `Expires ${expiryLabel}` : null,
    library
      ? "Saved library copy. Shared links stop working if the owner deletes it."
      : "Temporary link. It stops working when it expires.",
  ].filter((line): line is string => Boolean(line));

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  useEffect(() => {
    if (!byomOpen) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        byomPanelRef.current?.contains(target) ||
        byomButtonRef.current?.contains(target)
      ) {
        return;
      }
      setByomOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setByomOpen(false);
        byomButtonRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [byomOpen]);

  useEffect(() => {
    if (!tocOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        tocPanelRef.current?.contains(target) ||
        tocButtonRef.current?.contains(target)
      ) {
        return;
      }
      setTocOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTocOpen(false);
        tocButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [tocOpen]);

  // ⌘K / Ctrl+K opens the paper switcher from anywhere on the reader page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Mobile overflow menu: outside tap or Escape closes it and returns focus.
  useEffect(() => {
    if (!menuOpen) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        menuPanelRef.current?.contains(target) ||
        menuButtonRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const menuRow =
    "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent-soft";

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/90 py-3 backdrop-blur">
      <div className="mx-auto flex h-10 max-w-[1400px] items-center gap-2 px-4 sm:gap-4 sm:px-6">
        <BrandButton onClick={onHome} showWordmark={false} />

        <div className="min-w-0 flex-1">
          <p
            className="truncate font-reading text-[15px] font-semibold leading-5 text-foreground"
            title={data.title}
          >
            {data.title}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-none text-subtle">
            <a
              href={sourceExternalUrl(paperRef)}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-accent"
              title={`View on ${sourceLabel(data.source)}`}
            >
              {sourceCitation(paperRef)}
            </a>
            {isByom && (
              <span className="relative">
                <Pill
                  onClick={() => setByomOpen((value) => !value)}
                  ariaExpanded={byomOpen}
                  ariaLabel="Agent Assist paper details"
                  title="Agent Assist paper details"
                  buttonRef={byomButtonRef}
                >
                  {modelLabel ? `Parsed by ${modelLabel}` : "Parsed by AI"}
                </Pill>
                {byomOpen && (
                  <span
                    ref={byomPanelRef}
                    role="dialog"
                    aria-label="Agent Assist paper details"
                    className="absolute left-0 top-full z-40 mt-2 w-64 whitespace-normal rounded-lg border border-border bg-surface-raised p-3 text-[11px] leading-relaxed text-muted shadow-xl"
                  >
                    {byomDetails.map((line) => (
                      <span key={line} className="block">
                        {line}
                      </span>
                    ))}
                  </span>
                )}
              </span>
            )}
          </p>
        </div>

        {/* Paper actions for the currently open paper */}
        {(onTogglePdf || library) && (
          <div className="hidden items-center gap-2 border-l border-border pl-3 sm:flex">
            {onTogglePdf && (
              <button
                type="button"
                onClick={onTogglePdf}
                aria-pressed={Boolean(pdfOpen)}
                aria-label={pdfOpen ? "Close PDF side column" : "Open PDF side column"}
                title={
                  pdfOpen
                    ? "Close PDF side column"
                    : "Open PDF in side column"
                }
                className={`flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors sm:w-auto sm:px-3 ${
                  pdfOpen
                    ? "border-accent bg-accent text-white"
                    : "border-border bg-surface-raised text-muted hover:border-border-strong hover:text-foreground"
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M15 4v16" />
                </svg>
                <span className="sr-only sm:not-sr-only">
                  {pdfOpen ? "Hide PDF" : "Show PDF"}
                </span>
              </button>
            )}

            {library && (
              <>
                {libraryOwned ? (
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-accent/30 bg-accent/10 text-xs font-medium text-accent-strong sm:w-auto sm:px-3"
                    title="This paper is saved in your library"
                    aria-label="Saved in your library"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                    <span className="sr-only sm:not-sr-only">Saved</span>
                  </span>
                ) : signedIn ? (
                  onForkLibrary && (
                    <button
                      type="button"
                      onClick={onForkLibrary}
                      className="flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised text-xs font-medium text-muted transition-colors hover:border-border-strong hover:text-foreground sm:w-auto sm:px-3"
                      aria-label="Add this paper to your library"
                      title="Add this paper to your library"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M6 3h12v18l-6-4-6 4V3Z" />
                      </svg>
                      <span className="sr-only sm:not-sr-only">Save to library</span>
                    </button>
                  )
                ) : signedIn === null ? null : (
                  // Logging the flow: do not offer Save to anonymous users; it
                  // would only 401. Point them at sign-in instead.
                  <a
                    href="/account"
                    className="flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised text-xs font-medium text-muted transition-colors hover:border-border-strong hover:text-foreground sm:w-auto sm:px-3"
                    aria-label="Sign in to save this paper"
                    title="Sign in to save this paper to your library"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 3h12v18l-6-4-6 4V3Z" />
                    </svg>
                    <span className="sr-only sm:not-sr-only">Sign in to save</span>
                  </a>
                )}
                {libraryOwned && onDeleteLibrary && (
                  <button
                    type="button"
                    onClick={onDeleteLibrary}
                    className="flex h-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-raised px-3 text-xs font-medium text-red-600 transition-colors hover:border-red-300"
                    aria-label="Delete from your library"
                    title="Delete from your library"
                  >
                    Delete
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* App chrome: navigation, account, appearance */}
        <div className="flex items-center gap-2 border-l border-border pl-3">
          {showToc && (
            <button
              ref={tocButtonRef}
              type="button"
              onClick={() => setTocOpen((value) => !value)}
              aria-expanded={tocOpen}
              aria-controls="toc-panel"
              aria-label="Open table of contents"
              title="Contents"
              className="flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised text-xs font-medium text-muted transition-colors hover:border-border-strong hover:text-foreground sm:w-auto sm:px-3 xl:hidden"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
              </svg>
              <span className="sr-only sm:not-sr-only">Contents</span>
            </button>
          )}
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="open-another-panel"
            aria-label="Open a paper"
            title="Open a paper (⌘K or Ctrl+K)"
            className="flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised text-xs font-medium text-muted transition-colors hover:border-border-strong hover:text-foreground sm:w-auto sm:px-3"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <span className="sr-only sm:not-sr-only">Open</span>
          </button>
          <div className="hidden items-center gap-2 sm:flex">
            <AccountButton />
            <ThemeToggle />
          </div>
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            aria-expanded={menuOpen}
            aria-controls="paper-menu"
            aria-label="More actions"
            title="More actions"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-raised text-muted transition-colors hover:border-border-strong hover:text-foreground sm:hidden"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <circle cx="5" cy="12" r="1.7" />
              <circle cx="12" cy="12" r="1.7" />
              <circle cx="19" cy="12" r="1.7" />
            </svg>
          </button>
        </div>
      </div>

      {menuOpen && (
        <div
          id="paper-menu"
          ref={menuPanelRef}
          role="dialog"
          aria-label="More actions"
          className="absolute right-4 top-full z-40 mt-1 w-64 rounded-lg border border-border bg-surface-raised p-1 shadow-xl sm:hidden"
        >
          {onTogglePdf && (
            <button
              type="button"
              onClick={() => {
                onTogglePdf();
                setMenuOpen(false);
              }}
              aria-pressed={Boolean(pdfOpen)}
              className={menuRow}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M15 4v16" />
              </svg>
              {pdfOpen ? "Hide PDF column" : "Show PDF column"}
            </button>
          )}
          {library && libraryOwned && (
            <>
              <p className="flex items-center gap-2.5 px-3 py-2 text-sm text-accent-strong">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
                Saved in your library
              </p>
              {onDeleteLibrary && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDeleteLibrary();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-red-600 transition-colors hover:bg-accent-soft"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                  </svg>
                  Delete from library
                </button>
              )}
            </>
          )}
          {library && !libraryOwned && (
            signedIn && onForkLibrary ? (
              <button
                type="button"
                onClick={() => {
                  onForkLibrary();
                  setMenuOpen(false);
                }}
                className={menuRow}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 3h12v18l-6-4-6 4V3Z" />
                </svg>
                Save to library
              </button>
            ) : signedIn === false ? (
              <a href="/account" className={menuRow}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 3h12v18l-6-4-6 4V3Z" />
                </svg>
                Sign in to save
              </a>
            ) : null
          )}
          {(onTogglePdf || library) && (
            <div className="my-1 border-t border-border" />
          )}
          {accountsConfigured && signedIn !== null && (
            <a href="/account" className={menuRow}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
              </svg>
              {signedIn ? "Account" : "Sign in"}
            </a>
          )}
          <div className="flex items-center justify-between gap-3 py-1.5 pl-3 pr-1.5">
            <span className="text-sm text-foreground">Theme</span>
            <ThemeToggle />
          </div>
        </div>
      )}

      {open && (
        <div
          id="open-another-panel"
          ref={panelRef}
          role="region"
          aria-label="Open another paper"
          className="absolute inset-x-0 top-full border-b border-border bg-surface-raised p-3 shadow-xl sm:p-4"
        >
          <div className="mx-auto max-w-[720px]">
            <p className="mb-2 text-[11px] font-medium text-subtle">
              Open another paper
            </p>
            <UrlBar
              url={url}
              onUrlChange={onUrlChange}
              onSubmit={(value) => {
                if (onSubmit(value) !== false) setOpen(false);
              }}
              loading={loading}
              error={error}
              autoFocus
            />
          </div>
        </div>
      )}

      {tocOpen && showToc && (
        <div
          id="toc-panel"
          ref={tocPanelRef}
          role="region"
          aria-label="Table of contents"
          className="absolute inset-x-0 top-full border-b border-border bg-surface-raised p-3 shadow-xl sm:p-4 xl:hidden"
        >
          <div className="mx-auto max-h-80 max-w-[720px] overflow-y-auto">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-subtle">
              Contents
            </p>
            <ul className="space-y-1">
              {tocSections.map((section) => (
                <li key={section.id}>
                  <button
                    type="button"
                    onClick={() => scrollToAnchor(`section-${section.id}`)}
                    className={`block w-full rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent-soft ${
                      section.level === 2 ? "pl-5" : section.level === 3 ? "pl-8" : "pl-2"
                    }`}
                  >
                    {section.title}
                  </button>
                </li>
              ))}
              {hasReferences && (
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToAnchor("references")}
                    className="block w-full rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent-soft"
                  >
                    References
                  </button>
                </li>
              )}
            </ul>
          </div>
        </div>
      )}
    </header>
  );
}
