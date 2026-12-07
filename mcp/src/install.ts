#!/usr/bin/env node
/**
 * Install the bundled Paper Reader OpenCode skill and print the MCP
 * configuration. This is intentionally small and dependency-free:
 * the npm package ships the skill beside the build, so no repository
 * checkout or local build is required. The same binary also configures
 * Claude Desktop/Code (JSON) and ChatGPT Desktop (TOML) via --claude /
 * --claude-code / --chatgpt (M10a); the skill copy reuses the same dir.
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

export function claudeConfig(serverPath: string, token = "") {
  return {
    mcpServers: {
      "paper-reader": {
        command: process.execPath,
        args: [serverPath],
        env: {
          PAPER_READER_URL: DEFAULT_PAPER_READER_URL,
          PAPER_READER_TOKEN: token,
        },
      },
    },
  };
}

export function claudeDesktopConfigPath(
  platform = process.platform,
  env: Partial<NodeJS.ProcessEnv> = process.env,
): string {
  if (platform === "darwin") {
    return join(homedir(), "Library/Application Support/Claude/claude_desktop_config.json");
  }
  if (platform === "win32") {
    return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Claude/claude_desktop_config.json");
  }
  return join(homedir(), ".config/Claude/claude_desktop_config.json");
}

export function mergeMcpServersConfig(
  existingText: string | null,
  serverPath: string,
  token = "",
  label = "claude config",
) {
  let config: Record<string, unknown> = {};
  if (existingText) {
    try {
      const parsed: unknown = JSON.parse(existingText);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error(`${label} must contain a JSON object`);
      }
      config = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith(label)) throw err;
      throw new Error(`Invalid JSON in ${label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const existing = config.mcpServers ?? {};
  if (typeof existing !== "object" || existing === null || Array.isArray(existing)) {
    throw new Error('"mcpServers" must be a JSON object');
  }
  const entry = claudeConfig(serverPath, token).mcpServers["paper-reader"];
  return {
    ...config,
    mcpServers: { ...(existing as Record<string, unknown>), "paper-reader": entry },
  };
}

export function chatgptTomlBlock(serverPath: string, token = ""): string {
  const toml = (v: string) => JSON.stringify(v);
  return [
    "[mcp_servers.paper-reader]",
    `command = ${toml(process.execPath)}`,
    `args = [${toml(serverPath)}]`,
    "",
    "[mcp_servers.paper-reader.env]",
    `PAPER_READER_URL = ${toml(DEFAULT_PAPER_READER_URL)}`,
    `PAPER_READER_TOKEN = ${toml(token)}`,
    "",
  ].join("\n");
}

export function mergeChatgptToml(existingText: string | null, block: string): string {
  if (!existingText) return block;
  const lines = existingText.split("\n");
  const start = lines.findIndex((line) =>
    /^\s*\[mcp_servers\.("paper-reader"|'paper-reader'|paper-reader)\]\s*$/.test(line),
  );
  if (start === -1) {
    return `${existingText.replace(/\n+$/, "\n")}\n${block}`;
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*\[[^\]]+\]\s*$/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const before = lines.slice(0, start);
  const after = lines.slice(end);
  return [...before, ...block.trimEnd().split("\n"), ...after]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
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

  const token =
    options.env?.PAPER_READER_TOKEN?.trim() ??
    process.env.PAPER_READER_TOKEN?.trim() ??
    "";

  /** Value after a flag, when the next token isn't another flag. */
  const valueAfter = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    if (index === -1) return undefined;
    const next = argv[index + 1];
    return next && !next.startsWith("--") ? next : undefined;
  };

  // Claude Desktop: JSON mcpServers merge into the app config, skill copied
  // to the Claude skills dir (same bundled skill, client-agnostic wording).
  if (args.has("--claude")) {
    const path = valueAfter("--claude") ?? claudeDesktopConfigPath(process.platform, env);
    const resolved = resolve(path);
    const existing = existsSync(resolved) ? readFileSync(resolved, "utf8") : null;
    const merged = mergeMcpServersConfig(existing, join(here, "server.js"), token, "claude_desktop_config.json");
    writeFileSync(resolved, `${JSON.stringify(merged, null, 2)}\n`);
    const claudeSkill = env.PAPER_READER_CLAUDE_SKILL_HOME
      ? resolve(env.PAPER_READER_CLAUDE_SKILL_HOME)
      : join(homedir(), ".claude", "skills", "paper-reader");
    cpSync(skillSource, claudeSkill, { recursive: true });
    chmodSync(join(claudeSkill, "scripts", "crop-figures.mjs"), 0o755);
    log(`Merged Paper Reader MCP config into ${resolved}`);
    log(`Paper Reader skill installed at ${claudeSkill}`);
    if (!token) {
      log("Set PAPER_READER_TOKEN before re-running, or it will be empty in the config (restart Claude after).");
    }
  }

  // Claude Code: project-local .mcp.json (default ./mcp.json in cwd).
  if (args.has("--claude-code")) {
    const path = valueAfter("--claude-code") ?? resolve("./.mcp.json");
    const resolved = resolve(path);
    const existing = existsSync(resolved) ? readFileSync(resolved, "utf8") : null;
    const merged = mergeMcpServersConfig(existing, join(here, "server.js"), token, ".mcp.json");
    writeFileSync(resolved, `${JSON.stringify(merged, null, 2)}\n`);
    const claudeSkill = resolve("./.claude/skills/paper-reader");
    cpSync(skillSource, claudeSkill, { recursive: true });
    chmodSync(join(claudeSkill, "scripts", "crop-figures.mjs"), 0o755);
    log(`Merged Paper Reader MCP config into ${resolved}`);
    log(`Paper Reader skill installed at ${claudeSkill}`);
  }

  // ChatGPT Desktop: TOML merge for its local MCP servers table.
  if (args.has("--chatgpt")) {
    const path =
      valueAfter("--chatgpt") ??
      resolve(join(homedir(), ".codex/config.toml"));
    const resolved = resolve(path);
    const existing = existsSync(resolved) ? readFileSync(resolved, "utf8") : null;
    const block = chatgptTomlBlock(join(here, "server.js"), token);
    writeFileSync(resolved, mergeChatgptToml(existing, block));
    const chatgptSkill = join(homedir(), ".paper-reader", "skills", "paper-reader");
    cpSync(skillSource, chatgptSkill, { recursive: true });
    chmodSync(join(chatgptSkill, "scripts", "crop-figures.mjs"), 0o755);
    log(`Merged Paper Reader MCP config into ${resolved}`);
    log(
      `Paper Reader skill copied to ${join(chatgptSkill, "SKILL.md")}. Paste its contents into ChatGPT's custom instructions.`,
    );
  }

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
  if (!token) {
    log(
      "\nSet PAPER_READER_TOKEN in your shell before launching OpenCode:",
    );
    log("export PAPER_READER_TOKEN='your-publisher-token'");
  }
  return { target, config };
}
