"use client";

import type { ReactNode, Ref } from "react";

type PillProps = {
  children: ReactNode;
  className?: string;
  title?: string;
  onClick?: () => void;
  ariaLabel?: string;
  ariaExpanded?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
};

/**
 * Small provenance pill shared by the reader header and figure headers.
 * Keep the visual treatment in one place so a later design-system swap is a
 * single-component change.
 */
export default function Pill({
  children,
  className = "",
  title,
  onClick,
  ariaLabel,
  ariaExpanded,
  buttonRef,
}: PillProps) {
  const classes =
    `max-w-48 truncate rounded-full border border-accent/30 bg-accent/10 ` +
    `px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ` +
    `text-accent-strong ${className}`.trim();

  if (onClick) {
    return (
      <button
        ref={buttonRef}
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        aria-expanded={ariaExpanded}
        title={title}
        className={classes}
      >
        {children}
      </button>
    );
  }

  return (
    <span title={title} className={classes}>
      {children}
    </span>
  );
}
