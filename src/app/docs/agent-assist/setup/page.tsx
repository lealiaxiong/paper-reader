import type { Metadata } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import DocsMarkdown from "@/components/DocsMarkdown";
import DocsShell from "@/components/DocsShell";

export const metadata: Metadata = {
  title: "Agent Assist setup · Paper Reader",
  description:
    "Connect OpenCode, Claude Desktop/Code, Claude web, or ChatGPT Desktop to Paper Reader Agent Assist.",
};

function readSetupDoc(): string {
  const markdown = readFileSync(
    join(process.cwd(), "docs", "agent-assist-setup.md"),
    "utf8",
  );
  return markdown.replace(/^# .*\n+/, "");
}

export default function AgentAssistSetupPage() {
  return (
    <DocsShell
      current="setup"
      title="Agent Assist setup"
      description="Claude web, OpenCode, Claude Desktop/Code, or ChatGPT Desktop."
    >
      <div className="mt-8">
        <DocsMarkdown>{readSetupDoc()}</DocsMarkdown>
      </div>
    </DocsShell>
  );
}
