import Link from "next/link";
import SiteFooter from "@/components/SiteFooter";
import ThemeToggle from "@/components/ThemeToggle";

type DocsTab = "overview" | "setup";

type Props = {
  title: string;
  description: React.ReactNode;
  current: DocsTab;
  children: React.ReactNode;
};

const TABS: { id: DocsTab; href: string; label: string }[] = [
  { id: "overview", href: "/docs/agent-assist", label: "Overview" },
  { id: "setup", href: "/docs/agent-assist/setup", label: "Setup" },
];

/** Shared frame for the Agent Assist in-app docs. */
export default function DocsShell({
  title,
  description,
  current,
  children,
}: Props) {
  return (
    <div className="flex min-h-dvh flex-col">
      <main className="mx-auto w-full max-w-[760px] px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
        <header className="pb-8">
          <div className="flex items-center justify-between">
            <Link
              href="/"
              className="font-sans text-xs font-medium text-subtle transition-colors hover:text-foreground"
            >
              ← Paper Reader
            </Link>
            <ThemeToggle />
          </div>
          <h1 className="mt-5 font-reading text-4xl font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          <p className="mt-3 max-w-xl font-reading text-[16px] leading-relaxed text-muted">
            {description}
          </p>
          <nav
            aria-label="Agent Assist documentation"
            className="mt-6 flex items-center gap-1 border-b border-border"
          >
            {TABS.map((tab) => {
              const active = tab.id === current;
              return (
                <Link
                  key={tab.id}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`-mb-px border-b-2 px-3 py-2 font-sans text-sm font-medium transition-colors ${
                    active
                      ? "border-accent text-foreground"
                      : "border-transparent text-subtle hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>
        </header>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
