import type { Metadata } from "next";
import Link from "next/link";
import DocsShell from "@/components/DocsShell";

export const metadata: Metadata = {
  title: "Agent Assist · Paper Reader",
  description:
    "Use your own AI agent with Paper Reader: read PDF-only papers and add “In short” figure notes.",
};

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-[0.88em] text-foreground">
      {children}
    </code>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-10">
      <h2 className="font-reading text-2xl font-semibold tracking-tight text-foreground">
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-muted">
        {children}
      </div>
    </section>
  );
}

function Prompt({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-4 rounded-lg border border-border bg-surface px-4 py-3">
      <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.12em] text-subtle">
        Try asking
      </p>
      <p className="mt-1 font-reading text-[15px] italic leading-relaxed text-foreground">
        {children}
      </p>
    </div>
  );
}

export default function AgentAssistOverviewPage() {
  return (
    <DocsShell
      current="overview"
      title="Agent Assist"
      description="Use your own AI agent with Paper Reader in two ways: read PDF-only papers, and add plain-English “In short” notes to figures. Your agent does the model work with your quota; Paper Reader validates the result and renders it in the existing reader."
    >
      <div className="mt-8 rounded-xl border border-accent-border bg-accent-soft/40 p-4">
        <p className="text-[14px] leading-relaxed text-muted">
          <strong className="font-semibold text-foreground">
            Before you start:
          </strong>{" "}
          connect your agent once in{" "}
          <Link
            href="/docs/agent-assist/setup"
            className="text-accent underline decoration-accent/40 underline-offset-2 transition-colors hover:text-accent-strong"
          >
            Setup
          </Link>
          . Claude web takes about a minute and needs no terminal.
        </p>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface-raised p-4">
          <h3 className="font-sans text-sm font-semibold text-foreground">
            PDF-only papers
          </h3>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">
            Your agent reads the PDF and publishes a validated copy. Paper
            Reader returns a private reading link — no server-side PDF parsing,
            and no model bill for Paper Reader.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface-raised p-4">
          <h3 className="font-sans text-sm font-semibold text-foreground">
            “In short” figure notes
          </h3>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">
            Your agent writes 1–2 sentence notes for a paper’s figures,
            including papers Paper Reader already parsed deterministically. The
            notes appear in the existing <strong>In short</strong> panels.
          </p>
        </div>
      </div>

      <Section title="PDF-only papers">
        <p>
          Some arXiv papers have no HTML version, only a PDF. Agent Assist
          covers those: give your agent the arXiv ID and it reads the PDF
          itself, then publishes a validated copy using your model and quota.
          Paper Reader checks the title and authors against the arXiv record
          and renders the paper in the normal reader.
        </p>
        <p>
          If a paper already has an HTML version, Paper Reader can read it
          directly — no agent needed. Agent Assist only works with arXiv papers
          for now; uploading your own PDF isn’t supported.
        </p>
        <p>
          Before parsing, your agent checks your library by arXiv ID. If the
          paper is already saved, it reuses that durable link instead of
          publishing again.
        </p>
        <p>
          That publish returns a temporary link,{" "}
          <Code>/read/arxiv/&lt;your-id&gt;?h=&lt;code&gt;</Code>, which works
          for anyone who has it and expires in about six hours. When you’re
          signed in to Paper Reader — through Claude web, or with the personal
          key your local agent uses — the same publish also saves a durable copy
          to your library and returns{" "}
          <Code>/read/arxiv/&lt;your-id&gt;?d=&lt;code&gt;</Code>. That one
          keeps working until you delete the paper from your library, it’s still
          private to whoever you send it to, and signed-in readers can add their
          own copy.
        </p>
        <Prompt>
          Read arXiv:2612.06178 and publish it to Paper Reader.
        </Prompt>
      </Section>

      <Section title="“In short” figure notes">
        <p>
          For papers Paper Reader already reads from arXiv HTML, you can use
          your agent to add plain-English notes to the figures and tables. The
          paper and its figure mapping still come from Paper Reader’s normal
          parser; your agent only writes the notes.
        </p>
        <p>
          Paper Reader identifies figures and tables as <Code>f1</Code>,{" "}
          <Code>f2</Code>, … in the reader’s order, with tables in the same
          sequence. Ask your agent to publish the notes to Paper Reader rather
          than leaving them in chat. For an HTML paper, that returns a notes
          link <Code>/read/arxiv/&lt;your-id&gt;?e=&lt;code&gt;</Code> that
          lasts about six hours. If the paper was published through Agent
          Assist, the agent can instead include the notes when it publishes, or
          add them to the existing <Code>?h=</Code> link. If the paper is
          saved in your library, give the agent the <Code>?d=</Code> link and
          it can update that saved copy in place.
        </p>
        <p>
          Notes are plain text, at most 500 characters each, and must not invent
          numbers. The reader credits them as “In short” notes provided by your
          model.
        </p>
        <Prompt>
          Read arXiv:1706.03762 and publish an “In short” note for every figure
          and table to Paper Reader.
        </Prompt>
      </Section>

      <Section title="Privacy and sharing">
        <p>
          Your agent sends the paper to your model provider under that
          provider’s terms. Paper Reader stores the published copy and any notes
          so the link works: temporary links expire in about six hours, and
          saved library copies stay until you delete them.
        </p>
        <p>
          Anyone with a link can open it. Treat the full URL as a password:
          don’t share it publicly or cite it as a stable source.
        </p>
      </Section>

      <div className="mt-12 border-t border-border pt-6">
        <Link
          href="/docs/agent-assist/setup"
          className="inline-flex items-center rounded-full border border-accent/30 bg-accent px-4 py-2 font-sans text-sm font-medium text-white transition-colors hover:bg-accent-strong"
        >
          Connect your agent →
        </Link>
      </div>
    </DocsShell>
  );
}
