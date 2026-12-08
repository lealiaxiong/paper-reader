"use client";

import { useState } from "react";
import type { Section } from "@/lib/types";

type Props = {
  sections: Section[];
  activeSectionId: string | null;
  hasReferences: boolean;
};

/** Floating left-edge table of contents (xl+ only). */
export default function ReaderToc({
  sections,
  activeSectionId,
  hasReferences,
}: Props) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("paper-reader:toc-collapsed") === "1";
    } catch {
      return false;
    }
  });

  const toggle = () => {
    setCollapsed((value) => {
      try {
        window.localStorage.setItem(
          "paper-reader:toc-collapsed",
          value ? "0" : "1",
        );
      } catch {
        // Non-fatal: preference simply won't persist.
      }
      return !value;
    });
  };

  if (sections.length < 2) return null;

  const scrollTo = (anchor: string) => {
    document
      .getElementById(anchor)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <nav
      aria-label="Table of contents"
      className="fixed left-4 top-[calc(var(--header-height)+1rem)] z-20 hidden w-40 xl:block"
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        aria-controls="toc-list"
        className="mb-2 flex items-center gap-1.5 font-sans text-[11px] font-semibold uppercase tracking-wide text-subtle transition-colors hover:text-foreground"
      >
        <span>Contents</span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
          className={`transition-transform ${collapsed ? "-rotate-90" : ""}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {!collapsed && (
      <ul id="toc-list" className="max-h-[calc(100dvh-var(--header-height)-3rem)] space-y-1 overflow-y-auto border-l border-border pr-1">
        {sections.map((section) => {
          const active = section.id === activeSectionId;
          return (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => scrollTo(`section-${section.id}`)}
                aria-current={active ? "true" : undefined}
                title={section.title}
                className={`-ml-px block w-full truncate border-l-2 py-1 text-left text-[11px] leading-snug transition-colors ${
                  section.level === 2 ? "pl-3" : section.level === 3 ? "pl-5" : "pl-2"
                } ${
                  active
                    ? "border-accent font-medium text-foreground"
                    : "border-transparent text-muted hover:text-foreground"
                }`}
              >
                {section.title}
              </button>
            </li>
          );
        })}
        {hasReferences && (
          <li>
            <button
              type="button"
              onClick={() => scrollTo("references")}
              className="-ml-px block w-full truncate border-l-2 border-transparent py-1 pl-2 text-left text-[11px] leading-snug text-muted transition-colors hover:text-foreground"
            >
              References
            </button>
          </li>
        )}
      </ul>
      )}
    </nav>
  );
}
