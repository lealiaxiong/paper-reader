#!/usr/bin/env node
/**
 * Install the bundled Paper Reader OpenCode skill and print the MCP
 * configuration. This is intentionally small and dependency-free:
 * the npm package ships the skill beside the build, so no repository
 * checkout or local build is required.
 */
import {
  chmodSync,
  cpSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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

export function mergeOpencodeConfig(
  existingText: string | null,
  serverPath: string,
) {
  let config: Record<string, unknown> = {};
  if (existingText) {
    try {
      const parsed: unknown = JSON.parse(existingText);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("opencode.json must contain a JSON object");
      }
      config = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("opencode.json")) {
        throw err;
      }
      throw new Error(
        `Invalid JSON in opencode.json: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const existingMcp = config.mcp ?? {};
  if (
    typeof existingMcp !== "object" ||
    existingMcp === null ||
    Array.isArray(existingMcp)
  ) {
    throw new Error('"mcp" must be a JSON object in opencode.json');
  }
  const entry = opencodeConfig(serverPath).mcp["paper-reader"];
  return {
    ...config,
    mcp: { ...(existingMcp as Record<string, unknown>), "paper-reader": entry },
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
  const argv = options.args ?? process.argv.slice(2);
  const args = new Set(argv);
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

  if (args.has("--opencode-path")) {
    const index = argv.indexOf("--opencode-path");
    const path = argv[index + 1];
    if (!path) throw new Error("--opencode-path requires a file path");
    const resolved = resolve(path);
    const existing = existsSync(resolved)
      ? readFileSync(resolved, "utf8")
      : null;
    const merged = mergeOpencodeConfig(existing, join(here, "server.js"));
    writeFileSync(resolved, `${JSON.stringify(merged, null, 2)}\n`);
    log(`Merged Paper Reader MCP config into ${resolved}`);
  }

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
