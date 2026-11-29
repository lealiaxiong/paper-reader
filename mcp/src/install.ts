#!/usr/bin/env node
/**
 * Install the bundled Paper Reader OpenCode skill and print the MCP
 * configuration. This is intentionally small and dependency-free:
 * the npm package ships the skill beside the build, so no repository
 * checkout or local build is required.
 */
import { chmodSync, cpSync, existsSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_PAPER_READER_URL =
  "https://paper-reader-omega.vercel.app";

function findSkillSource(here: string): string | undefined {
  const candidates = [
    join(here, "skills", "paper-reader"),
    join(here, "..", "skills", "paper-reader"),
    join(here, "..", ".opencode", "skills", "paper-reader"),
    join(here, "..", "..", ".opencode", "skills", "paper-reader"),
  ];
  return candidates.find((candidate) =>
    existsSync(join(candidate, "SKILL.md")),
  );
}

export function opencodeConfig(serverPath: string) {
  return {
    mcp: {
      "paper-reader": {
        type: "local",
        command: [process.execPath, serverPath],
        environment: {
          PAPER_READER_URL: DEFAULT_PAPER_READER_URL,
          PAPER_READER_TOKEN: "{env:PAPER_READER_TOKEN}",
        },
      },
    },
  };
}

export function install(options: {
  args?: string[];
  env?: Partial<NodeJS.ProcessEnv>;
  here?: string;
  log?: (message: string) => void;
} = {}) {
  const here = options.here ?? dirname(fileURLToPath(import.meta.url));
  const skillSource = findSkillSource(here);
  if (!skillSource) throw new Error("Bundled skill not found");

  const env = options.env ?? process.env;
  const target = env.PAPER_READER_SKILL_HOME
    ? resolve(env.PAPER_READER_SKILL_HOME)
    : join(homedir(), ".opencode", "skills", "paper-reader");
  const log = options.log ?? ((message: string) => console.log(message));
  const args = new Set(options.args ?? process.argv.slice(2));
  const config = opencodeConfig(join(here, "server.js"));

  if (args.has("--check")) {
    log(
      JSON.stringify(
        {
          skill: target,
          installed: existsSync(join(target, "SKILL.md")),
        },
        null,
        2,
      ),
    );
    return { target, config };
  }

  cpSync(skillSource, target, { recursive: true });
  chmodSync(join(target, "scripts", "crop-figures.mjs"), 0o755);

  if (args.has("--config")) {
    const path = join(
      tmpdir(),
      `paper-reader-opencode-${process.pid}.json`,
    );
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    log(`Wrote ${path}`);
  }

  log(`Paper Reader skill installed at ${target}`);
  log("Add this to your OpenCode MCP configuration:");
  log(JSON.stringify(config, null, 2));
  const token =
    options.env?.PAPER_READER_TOKEN?.trim() ??
    process.env.PAPER_READER_TOKEN?.trim();
  if (!token) {
    log(
      "\nSet PAPER_READER_TOKEN in your shell before launching OpenCode:",
    );
    log("export PAPER_READER_TOKEN='your-publisher-token'");
  }
  return { target, config };
}

if (process.argv[2] === "install") {
  install({ args: process.argv.slice(2), env: process.env });
}
