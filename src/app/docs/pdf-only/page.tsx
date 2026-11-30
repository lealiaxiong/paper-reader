import type { Metadata } from "next";
import Link from "next/link";
import SiteFooter from "@/components/SiteFooter";
import ThemeToggle from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "PDF-only papers · Paper Reader",
  description:
    "Read PDF-only arXiv papers in Paper Reader with your own model: OpenCode skill, local MCP server, and manual publishing.",
};

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="whitespace-nowrap rounded bg-surface px-1.5 py-0.5 font-mono text-[0.88em] text-foreground">
      {children}
    </code>
  );
}

function Pre({ children }: { children: React.ReactNode }) {
  return (
    <pre className="mt-3 overflow-x-auto rounded-xl border border-border bg-surface p-4 font-mono text-[13px] leading-relaxed text-foreground">
      {children}
    </pre>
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

function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 marker:text-border-strong">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

export default function PdfOnlyDocsPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <main className="mx-auto w-full max-w-[760px] px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
        <header className="border-b border-border pb-8">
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
            PDF-only papers
          </h1>
          <p className="mt-3 max-w-xl font-reading text-[16px] leading-relaxed text-muted">
            Some arXiv papers are PDF-only. Paper Reader can still read them:
            your agent opens the PDF and publishes a short-lived reading link
            using your model.
          </p>
        </header>

        <Section title="What you get">
          <p>
            You give the agent an arXiv ID; it reads the PDF and sends Paper
            Reader a validated payload. Paper Reader checks it against the
            arXiv record and returns a private reading link —{" "}
            <Code>/read/arxiv/&lt;your-id&gt;?h=&lt;code&gt;</Code> — that lasts
            about six hours (the reader shows the exact expiry).
          </p>
          <p>
            With an agent key from your account, the publish also returns a
            durable library link —{" "}
            <Code>/read/arxiv/&lt;your-id&gt;?d=&lt;code&gt;</Code> — saved to your
            library with no expiry until you delete it. Share that one for
            stable links; recipients can save their own copy from it.
          </p>
          <p>
            The link expires, so tell your agent where to save the JSON payload
            it sends and keep the paper or its arXiv PDF for longer. By
            default, the agent should ask or propose{" "}
            <Code>~/Documents/paper-reader/payloads/</Code> rather than storing
            payloads inside the Paper Reader repository. When the link
            expires, send the saved payload to{" "}
            <Code>publish_paper</Code> again instead of re-reading the PDF.
          </p>
        </Section>

        <Section title="Before you start">
          <List
            items={[
              <span key="a">Node.js and npm.</span>,
              <span key="b">OpenCode installed.</span>,
              <span key="c">A model with usable quota or API access.</span>,
              <span key="d">
                A publisher token from the Paper Reader operator (see{" "}
                <Code>Publisher token</Code> below).
              </span>,
              <span key="e">
                Permission for the agent to download the arXiv PDF when it
                needs it.
              </span>,
            ]}
          />
        </Section>

        <Section title="Agent-assisted reading (OpenCode)">
          <p>
            Install the published tools; no repository clone or build is
            required. The installer copies the skill to your OpenCode skills
            directory and prints the MCP configuration.
          </p>
          <Pre>{`npx -y paper-reader-mcp install`}</Pre>
          <p>
            To merge the MCP entry into an existing <Code>opencode.json</Code>{" "}
            instead of copying it by hand, run:
          </p>
          <Pre>{`npx -y paper-reader-mcp install --opencode-path ./opencode.json`}</Pre>
          <p>
            The installer validates the existing file and preserves its other
            keys. Without <Code>--opencode-path</Code>, it only prints the
            block for you to add.
          </p>
          <p>
            Before its next publish, ask your agent where to save the JSON
            payload it emits (for example,{" "}
            <Code>
              ~/Documents/paper-reader/payloads/paper-reader-&lt;your-id&gt;.json
            </Code>
            ) so it can be re-sent when the link expires:
          </p>
          <Pre>{`export PAPER_READER_TOKEN='your-publisher-token'`}</Pre>
          <p>
            Add the printed MCP block to the <Code>opencode.json</Code> that
            OpenCode loads (global config or project root), keeping any
            existing keys:
          </p>
          <Pre>{`{
  "mcp": {
    "paper-reader": {
      "type": "local",
      "command": ["npx", "-y", "paper-reader-mcp"],
      "environment": {
        "PAPER_READER_URL": "https://paper-reader-omega.vercel.app",
        "PAPER_READER_TOKEN": "{env:PAPER_READER_TOKEN}"
      }
    }
  }
}`}</Pre>
          <p>
            Restart OpenCode, then use a prompt with your paper&apos;s arXiv ID:
          </p>
          <Pre>{`Read arXiv <your-id> with the paper-reader skill and publish a Paper Reader link.`}</Pre>
          <p>
            Success looks like a browser URL of the form{" "}
            <Code>/read/arxiv/&lt;your-id&gt;?h=&lt;code&gt;</Code>. Open it to
            verify; it expires in about six hours. The skill calls{" "}
            <Code>paper_format</Code>, reads the PDF natively (or renders pages
            locally when needed), calls <Code>publish_paper</Code>, and returns
            the URL. If your agent cannot read the PDF natively, its page
            renderer uses <Code>pdftoppm</Code>, <Code>mutool</Code>, or{" "}
            <Code>pdfimages</Code>; install one if that step fails.
          </p>
        </Section>

        <Section title="Publisher token">
          <p>
            Publishing is beta-gated: ask the project owner for a publisher
            token and export <Code>PAPER_READER_TOKEN</Code> before launching
            OpenCode. If you get <Code>503 PUBLISH_DISABLED</Code>, the
            deployment has publishing disabled; <Code>401 UNAUTHORIZED</Code>{" "}
            means the token is wrong.
          </p>
        </Section>

        <Section title="Privacy and sharing">
          <p>
            The private link works for anyone who has it. Treat the full URL as
            a password: don&apos;t share it publicly or cite it as a stable
            source. When an HTML reader appears later, use that stable version.
          </p>
        </Section>

        <Section title="Troubleshooting">
          <List
            items={[
              <span key="mcp">
                MCP does not load: verify the package is installed and restart
                OpenCode. Run{" "}
                <Code>npx -y paper-reader-mcp install --check</Code> or check the logs
                from the MCP command to see startup errors.
              </span>,
              <span key="token">
                <Code>401 UNAUTHORIZED</Code> or{" "}
                <Code>503 PUBLISH_DISABLED</Code>: verify your publisher token
                and confirm the deployment has publishing enabled.
              </span>,
              <span key="expired">
                Link expired: ask the agent to re-send the saved JSON payload
                with <Code>publish_paper</Code>.
              </span>,
              <span key="html">
                <Code>409 HTML_AVAILABLE</Code>: open{" "}
                <Code>/read/arxiv/&lt;your-id&gt;</Code> on the Paper Reader
                site instead.
              </span>,
            ]}
          />
        </Section>

        <Section title="Appendix: calling the API">
          <p>
            Engineers can call the API directly. The payload must look like{" "}
            <Code>paper_format</Code> returns. Successful responses include a
            short-lived <Code>url</Code> and its expiry time. The long random
            code in that URL is what makes the link private.
          </p>
          <Pre>{`export PAPER_READER_URL="https://paper-reader-omega.vercel.app"
export PAPER_READER_TOKEN="your-publisher-token"

curl -X POST "$PAPER_READER_URL/api/publish" \\
  -H "authorization: Bearer $PAPER_READER_TOKEN" \\
  -H "content-type: application/json" \\
  --data-binary @payload.json`}</Pre>
          <p>
            <Code>409 HTML_AVAILABLE</Code> means use the HTML/ar5iv reader;
            <Code>422</Code> means the metadata or figure source needs fixing;
            <Code>410</Code> means the link expired and the agent should rerun;
            <Code>429</Code> means retry; <Code>503</Code> means metadata or
            publishing is temporarily unavailable or disabled.
          </p>
        </Section>

        <Section title="Appendix: running locally">
          <p>
            Most readers should use the hosted deployment above. For local
            development, run the app with publishing enabled:
          </p>
          <Pre>{`git clone https://github.com/lealiaxiong/paper-reader paper-reader
cd paper-reader
npm install
PUBLISH_TOKENS='your-publisher-token' npm run dev`}</Pre>
          <p>
            Then set <Code>PAPER_READER_URL</Code> to{" "}
            <Code>http://localhost:3000</Code> in the MCP config and use the
            same token as <Code>PAPER_READER_TOKEN</Code>. The local server only
            enables publishing when <Code>PUBLISH_TOKENS</Code> is set. Build
            the MCP server as shown above.
          </p>
        </Section>
      </main>
      <SiteFooter />
    </div>
  );
}
