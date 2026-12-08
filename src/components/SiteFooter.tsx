import Link from "next/link";

export default function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-border">
      <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-2 py-6 font-sans text-[13px] text-subtle sm:flex-row sm:items-center sm:justify-between">
          <p>Papers from arXiv</p>
          <nav
            aria-label="Project links"
            className="flex flex-wrap items-center gap-x-4 gap-y-1"
          >
            <Link
              href="/docs/agent-assist"
              className="transition-colors hover:text-foreground"
            >
              Agent Assist
            </Link>
            <Link
              href="/changelog"
              className="transition-colors hover:text-foreground"
            >
              Changelog
            </Link>
            <a
              href="https://github.com/lealiaxiong/paper-reader"
              target="_blank"
              rel="noopener noreferrer"
              title="GitHub (opens in a new tab)"
              className="transition-colors hover:text-foreground"
            >
              GitHub<span aria-hidden="true"> ↗</span>
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
