import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const REPO_BLOB = "https://github.com/lealiaxiong/paper-reader/blob/main";

/** Keep repo-relative links working when the markdown is rendered in-app. */
function resolveHref(href?: string): string | undefined {
  if (!href) return href;
  if (href === "./agent-assist.md" || href === "../agent-assist.md") {
    return "/docs/agent-assist";
  }
  if (href.startsWith("../") || href.startsWith("./")) {
    return `${REPO_BLOB}/${href.replace(/^\.\.?\//, "")}`;
  }
  return href;
}

const components: Components = {
  h2: ({ children }) => (
    <h2 className="mt-12 scroll-mt-24 border-t border-border pt-8 font-reading text-2xl font-semibold tracking-tight text-foreground first:mt-0 first:border-0 first:pt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-8 font-sans text-xs font-semibold uppercase tracking-[0.12em] text-subtle">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="mt-3 text-[15px] leading-relaxed text-muted">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="mt-3 list-disc space-y-1 pl-5 marker:text-border-strong">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="mt-3 list-decimal space-y-2 pl-5 marker:text-subtle">
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li className="pl-1 text-[15px] leading-relaxed text-muted">{children}</li>
  ),
  blockquote: ({ children }) => (
    <blockquote className="mt-3 border-l-2 border-accent-border bg-accent-soft/40 py-2 pl-4 pr-3 text-[15px] leading-relaxed text-muted">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-left text-[14px]">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-border">{children}</thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-border">{children}</tbody>
  ),
  th: ({ children }) => (
    <th className="py-2 pr-4 text-left font-sans text-xs font-semibold uppercase tracking-[0.08em] text-subtle">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="py-2 pr-4 align-top text-muted">{children}</td>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  a: ({ href, children }) => {
    const resolved = resolveHref(href);
    const className =
      "text-accent underline decoration-accent/40 underline-offset-2 transition-colors hover:text-accent-strong";
    if (resolved?.startsWith("/")) {
      return (
        <Link href={resolved} className={className}>
          {children}
        </Link>
      );
    }
    return (
      <a
        href={resolved}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        {children}
      </a>
    );
  },
  pre: ({ children }) => (
    <pre className="mt-3 overflow-x-auto rounded-xl border border-border bg-surface p-4 font-mono text-[13px] leading-relaxed text-foreground">
      {children}
    </pre>
  ),
  code: ({ className, children }) => {
    const block = className?.includes("language-") || String(children).includes("\n");
    if (block) {
      return <code className="font-mono text-[13px]">{children}</code>;
    }
    return (
      <code className="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-[0.88em] text-foreground">
        {children}
      </code>
    );
  },
};

export default function DocsMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </ReactMarkdown>
  );
}
