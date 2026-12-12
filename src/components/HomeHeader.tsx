"use client";

import BrandButton from "./Brand";
import ThemeToggle from "./ThemeToggle";
import UrlBar from "./UrlBar";
import AccountButton from "./AccountButton";

type Props = {
  url: string;
  onUrlChange: (value: string) => void;
  onSubmit: (value?: string) => void;
  loading: boolean;
  error: string | null;
  onHome: () => void;
};

/**
 * Landing/fallback header with the paper URL form.
 *
 * On phones the form gets its own row under the brand and chrome, so the
 * input is never squeezed between four other controls. The header only
 * sticks at sm+ to keep the mobile viewport free.
 */
export default function HomeHeader({
  url,
  onUrlChange,
  onSubmit,
  loading,
  error,
  onHome,
}: Props) {
  return (
    <header className="z-20 border-b border-border bg-background/90 py-3 backdrop-blur sm:sticky sm:top-0">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-3 gap-y-2 px-4 sm:flex-nowrap sm:gap-5 sm:px-6">
        <BrandButton onClick={onHome} />
        {/* order-* puts the form on row two below sm without duplicating it. */}
        <div className="order-3 w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">
          <UrlBar
            url={url}
            onUrlChange={onUrlChange}
            onSubmit={onSubmit}
            loading={loading}
            error={error}
          />
        </div>
        <div className="order-2 ml-auto flex items-center gap-2 sm:order-none sm:ml-0">
          <AccountButton />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
