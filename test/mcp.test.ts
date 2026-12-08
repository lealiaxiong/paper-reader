import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHandoffPayload, PublishPayloadError } from "@/lib/handoff-payload";
import {
  EXAMPLE,
  SCHEMA,
  configFromEnv,
  findLibraryPaper,
  formatPaperFormat,
  parsePaperUrl,
  publishExplanations,
  publishPaper,
} from "../mcp/src/publish";
import {
  chatgptTomlBlock,
  claudeConfig,
  claudeDesktopConfigPath,
  install,
  mergeChatgptToml,
  mergeMcpServersConfig,
  mergeOpencodeConfig,
  opencodeConfig,
} from "../mcp/src/install";

function fakeFetch(response: unknown, status = 201, ok = true) {
  const fn = vi.fn(async () => ({
    ok,
    status,
    json: async () => response,
  }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function env(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  return overrides;
}

describe("configFromEnv", () => {
  it("defaults PAPER_READER_URL to the hosted Paper Reader deployment", () => {
    expect(() => configFromEnv(env({}))).toThrow("PAPER_READER_TOKEN");
    expect(
      configFromEnv(env({ PAPER_READER_TOKEN: "secret" })).baseUrl,
    ).toBe("https://paper-reader-omega.vercel.app");
    expect(
      configFromEnv(env({ PAPER_READER_URL: "https://paper-reader.example", PAPER_READER_TOKEN: "secret" })).baseUrl,
    ).toBe("https://paper-reader.example");
  });

  it("accepts https and localhost but not plain http elsewhere", () => {
    expect(
      configFromEnv(
        env({
          PAPER_READER_URL: "http://localhost:3000",
          PAPER_READER_TOKEN: "secret",
        }),
      ),
    ).toEqual({ baseUrl: "http://localhost:3000", token: "secret" });
    expect(
      configFromEnv(
        env({
          PAPER_READER_URL: "https://paper-reader.example/",
          PAPER_READER_TOKEN: "secret",
        }),
      ).baseUrl,
    ).toBe("https://paper-reader.example");
    expect(() =>
      configFromEnv(
        env({
          PAPER_READER_URL: "http://paper-reader.example",
          PAPER_READER_TOKEN: "secret",
        }),
      ),
    ).toThrow("https");
  });
});

describe("paper format", () => {
  it("describes the publish schema and example", () => {
    const text = formatPaperFormat();
    expect(text).toContain("arxivId");
    expect(text).toContain('"pattern": "^\\\\d{4}\\\\.\\\\d{4,5}$"');
    expect(text).toContain("@@K0@@");
    expect(text).toContain("imageUrl/imageUrls/panelRows are not accepted in v1");
    expect(text).toContain("~/Documents/paper-reader/payloads");
    expect(SCHEMA).toEqual(
      expect.objectContaining({
        type: "object",
      }),
    );
    expect(EXAMPLE).toEqual(
      expect.objectContaining({ arxivId: "2401.01234" }),
    );
  });

  it("splits local vs remote instructions", () => {
    const local = formatPaperFormat();
    const remote = formatPaperFormat({ surface: "remote" });
    expect(local).toContain("~/Documents/paper-reader/payloads");
    expect(remote).not.toContain("~/Documents/paper-reader/payloads");
    expect(remote).toContain("Call publish_paper immediately");
    expect(remote).toContain("arxivId");
    for (const text of [local, remote]) {
      expect(text).toContain("figure graphic itself");
      expect(text).toContain("which can differ from the page carrying the caption");
    }
  });
});

describe("schema compatibility (tools package vs server validator)", () => {
  it("accepts the worked EXAMPLE through the server validator", () => {
    const built = buildHandoffPayload(EXAMPLE);
    expect(built.arxivId).toBe("2401.01234");
    expect(built.payload.provenance).toBe("byom");
    expect(built.payload.format).toBe("pdf");
    expect(built.payload.paraFigureMap).toEqual({ p1: ["f1"] });
    expect(built.payload.sections).toEqual([
      { id: "s1", title: "Introduction", level: 1, paragraphId: "p1" },
    ]);
    expect(built.payload.bibliography?.[0].id).toBe("r1");
    expect(built.payload.paragraphs[0].html).toContain(
      '<a href="https://arxiv.org/abs/2401.01234"',
    );
  });

  it("requires the same top-level fields on both sides", () => {
    expect(SCHEMA.required).toEqual([
      "arxivId",
      "title",
      "authors",
      "paragraphs",
      "figures",
    ]);
    // Unknown top-level keys are rejected by both: additionalProperties:false
    // in the JSON Schema and .strict() in the server Zod schema.
    expect(() =>
      buildHandoffPayload({ ...EXAMPLE, extra: true }),
    ).toThrowError(PublishPayloadError);
  });

  it("documents the intentional imageUrl divergence", () => {
    // The tools schema forbids imageUrl outright (additionalProperties:false);
    // the server accepts the key only to return INVALID_FIGURE_SOURCE.
    const figureProperties = (
      SCHEMA.properties as Record<
        string,
        { items?: { properties?: Record<string, unknown> } }
      >
    ).figures.items?.properties;
    expect(figureProperties).not.toHaveProperty("imageUrl");
    expect(() =>
      buildHandoffPayload({
        ...EXAMPLE,
        figures: [
          {
            id: "f1",
            label: "Figure 1",
            number: 1,
            kind: "figure",
            caption: "Figure 1: Training loss by epoch.",
            imageUrl: "https://example.com/f1.png",
          },
        ],
      }),
    ).toThrowError(/imageUrl/);
  });
});

describe("publishPaper", () => {
  const config = { baseUrl: "http://localhost:3000", token: "secret" };
  const payload = { arxivId: "2401.01234" };

  it("posts JSON with a bearer token and returns the URL", async () => {
    const fetchFn = fakeFetch({
      slug: "AAAAAAAAAAAAAAAAAAAAAAAA",
      url: "http://localhost:3000/read/arxiv/2401.01234?h=AAAAAAAAAAAAAAAAAAAAAAAA",
      expiresAt: "2026-01-01T00:00:00.000Z",
      deduped: false,
    });

    const result = await publishPaper(config, payload);
    expect(result.url).toContain("?h=");
    const call = (fetchFn as unknown as { mock: { calls: unknown[][] } }).mock
      .calls[0] as [string, RequestInit];
    expect(call[0]).toBe("http://localhost:3000/api/publish");
    expect(call[1].headers).toEqual(
      expect.objectContaining({ authorization: "Bearer secret" }),
    );
    expect(call[1].body).toBe(JSON.stringify(payload));
  });

  it("surfaces server error codes", async () => {
    fakeFetch(
      { error: { code: "HTML_AVAILABLE", message: "Use the HTML reader" } },
      409,
      false,
    );
    await expect(publishPaper(config, payload)).rejects.toThrow(
      "Use the HTML reader [HTML_AVAILABLE]",
    );
  });

  it("rejects malformed success bodies", async () => {
    fakeFetch({ url: 1, slug: "x", expiresAt: "", deduped: false });
    await expect(publishPaper(config, payload)).rejects.toThrow("malformed");
  });
});

describe("publishExplanations", () => {
  const config = { baseUrl: "http://localhost:3000", token: "secret" };

  it("parses paper URLs into arxivId and slugs", () => {
    expect(
      parsePaperUrl("https://paper-reader.example/read/arxiv/2401.01234"),
    ).toEqual({ arxivId: "2401.01234" });
    expect(
      parsePaperUrl(
        "https://paper-reader.example/read/arxiv/2401.01234?h=AAAAAAAAAAAAAAAAAAAAAAAA",
      ),
    ).toEqual({ arxivId: "2401.01234", slug: "AAAAAAAAAAAAAAAAAAAAAAAA" });
    expect(
      parsePaperUrl("/read/arxiv/2401.01234?e=BBBBBBBBBBBBBBBBBBBBBBBB"),
    ).toEqual({ arxivId: "2401.01234", eSlug: "BBBBBBBBBBBBBBBBBBBBBBBB" });
    expect(
      parsePaperUrl(
        "https://paper-reader.example/read/arxiv/2401.01234?d=CCCCCCCCCCCCCCCCCCCCCCCC",
      ),
    ).toEqual({ arxivId: "2401.01234", librarySlug: "CCCCCCCCCCCCCCCCCCCCCCCC" });
    expect(() => parsePaperUrl("https://example.com/other")).toThrow(
      "/read/arxiv",
    );
  });

  it("posts overlay glosses for a deterministic paper", async () => {
    const fetchFn = fakeFetch({
      slug: "BBBBBBBBBBBBBBBBBBBBBBBB",
      url: "http://localhost:3000/read/arxiv/2401.01234?e=BBBBBBBBBBBBBBBBBBBBBBBB",
      expiresAt: "2026-01-01T00:00:00.000Z",
    });
    const result = await publishExplanations(config, {
      paperUrl: "http://localhost:3000/read/arxiv/2401.01234",
      explanations: { f1: "Short gloss." },
      client: { name: "opencode", model: "muse-ember" },
    });
    expect(result.url).toContain("?e=");
    const call = (fetchFn as unknown as { mock: { calls: unknown[][] } })
      .mock.calls[0] as [string, RequestInit];
    expect(call[0]).toBe("http://localhost:3000/api/explanations");
    expect(JSON.parse(call[1].body as string)).toEqual({
      arxivId: "2401.01234",
      explanations: { f1: "Short gloss." },
      client: { name: "opencode", model: "muse-ember" },
    });
  });

  it("sends the library slug when the URL carries ?d=", async () => {
    const fetchFn = fakeFetch({
      slug: "CCCCCCCCCCCCCCCCCCCCCCCC",
      url: "http://localhost:3000/read/arxiv/2401.01234?d=CCCCCCCCCCCCCCCCCCCCCCCC",
      updatedAt: "2026-01-01T00:00:00.000Z",
      durable: true,
      updated: true,
    });
    const result = await publishExplanations(config, {
      paperUrl:
        "http://localhost:3000/read/arxiv/2401.01234?d=CCCCCCCCCCCCCCCCCCCCCCCC",
      explanations: { f1: "Short gloss." },
    });
    expect(result.url).toContain("?d=");
    expect(result.durable).toBe(true);
    const call = (fetchFn as unknown as { mock: { calls: unknown[][] } })
      .mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(call[1].body as string)).toEqual({
      arxivId: "2401.01234",
      librarySlug: "CCCCCCCCCCCCCCCCCCCCCCCC",
      explanations: { f1: "Short gloss." },
    });
  });

  it("sends the handoff slug when the URL carries ?h=", async () => {
    const fetchFn = fakeFetch({
      slug: "AAAAAAAAAAAAAAAAAAAAAAAA",
      url: "http://localhost:3000/read/arxiv/2401.01234?h=AAAAAAAAAAAAAAAAAAAAAAAA",
      expiresAt: "2026-01-01T00:00:00.000Z",
      updated: true,
    });
    await publishExplanations(config, {
      paperUrl:
        "http://localhost:3000/read/arxiv/2401.01234?h=AAAAAAAAAAAAAAAAAAAAAAAA",
      explanations: { f1: "Short gloss." },
    });
    const call = (fetchFn as unknown as { mock: { calls: unknown[][] } })
      .mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(call[1].body as string)).toEqual({
      arxivId: "2401.01234",
      slug: "AAAAAAAAAAAAAAAAAAAAAAAA",
      explanations: { f1: "Short gloss." },
    });
  });
});

describe("findLibraryPaper", () => {
  const config = { baseUrl: "http://localhost:3000", token: "secret" };

  it("returns the existing durable link when found", async () => {
    const fetchFn = fakeFetch({
      found: true,
      slug: "CCCCCCCCCCCCCCCCCCCCCCCC",
      url: "http://localhost:3000/read/arxiv/2401.01234?d=CCCCCCCCCCCCCCCCCCCCCCCC",
      arxivId: "2401.01234",
      title: "A Test Paper",
      updatedAt: "2026-12-01T00:00:00.000Z",
      hasNotes: true,
      explainedFigureIds: ["f1"],
    }, 200, true);

    const result = await findLibraryPaper(config, "2401.01234");
    expect(result.found).toBe(true);
    expect(result.url).toContain("?d=");
    expect(result.hasNotes).toBe(true);
    const call = (fetchFn as unknown as { mock: { calls: unknown[][] } })
      .mock.calls[0] as [string, RequestInit];
    expect(call[0]).toBe(
      "http://localhost:3000/api/library?arxivId=2401.01234",
    );
    expect(call[1].headers).toEqual(
      expect.objectContaining({ authorization: "Bearer secret" }),
    );
  });

  it("returns found: false instead of a link", async () => {
    fakeFetch({ found: false, arxivId: "2401.01234" }, 200, true);

    const result = await findLibraryPaper(config, "2401.01234");
    expect(result).toEqual({ found: false, arxivId: "2401.01234" });
  });
});

describe("installer", () => {
  it("generates the hosted MCP configuration", () => {
    expect(opencodeConfig("/tmp/paper-reader-mcp/dist/server.js")).toEqual({
      mcp: {
        "paper-reader": {
          type: "local",
          command: [process.execPath, "/tmp/paper-reader-mcp/dist/server.js"],
          environment: {
            PAPER_READER_URL: "https://paper-reader-omega.vercel.app",
            PAPER_READER_TOKEN: "{env:PAPER_READER_TOKEN}",
          },
        },
      },
    });
  });

  it("generates the Claude (mcpServers) configuration", () => {
    expect(claudeConfig("/tmp/paper-reader-mcp/dist/server.js", "tok123")).toEqual({
      mcpServers: {
        "paper-reader": {
          command: process.execPath,
          args: ["/tmp/paper-reader-mcp/dist/server.js"],
          env: {
            PAPER_READER_URL: "https://paper-reader-omega.vercel.app",
            PAPER_READER_TOKEN: "tok123",
          },
        },
      },
    });
    expect(claudeDesktopConfigPath("darwin")).toContain(
      "Library/Application Support/Claude/claude_desktop_config.json",
    );
    expect(claudeDesktopConfigPath("win32", { APPDATA: "C:\\Roam" })).toContain(
      "claude_desktop_config.json",
    );
  });

  it("merges Claude JSON preserving other servers", () => {
    const merged = mergeMcpServersConfig(
      JSON.stringify({ mcpServers: { other: { command: "x" } } }),
      "/tmp/server.js",
      "tok",
    ) as { mcpServers: Record<string, unknown> };
    expect(merged.mcpServers.other).toEqual({ command: "x" });
    expect(merged.mcpServers["paper-reader"]).toMatchObject({ command: process.execPath });
    expect(() =>
      mergeMcpServersConfig("not json", "/tmp/server.js", "t"),
    ).toThrow(/Invalid JSON/);
  });

  it("merges ChatGPT TOML blocks (append + replace)", () => {
    const block = chatgptTomlBlock("/tmp/server.js", "tok");
    const added = mergeChatgptToml('[mcp_servers.other]\ncommand = "x"\n', block);
    expect(added).toContain('[mcp_servers.paper-reader]');
    expect(added).toContain('[mcp_servers.other]');
    // Re-running replaces the section rather than duplicating it.
    const replaced = mergeChatgptToml(added, block);
    expect(replaced.match(/\[mcp_servers\.paper-reader\]/g)).toHaveLength(1);
    expect(replaced).toContain("PAPER_READER_TOKEN = \"tok\"");
  });

  it("copies the bundled skill without a repository checkout", () => {
    const root = mkdtempSync(join(tmpdir(), "paper-reader-mcp-test-"));
    const logs: string[] = [];
    try {
      const { target, config } = install({
        args: ["install"],
        env: { PAPER_READER_SKILL_HOME: join(root, "skill") },
        log: (message) => logs.push(message),
      });

      expect(existsSync(join(target, "SKILL.md"))).toBe(true);
      expect(existsSync(join(target, "scripts", "crop-figures.mjs"))).toBe(true);
      expect(config.mcp["paper-reader"]).toMatchObject({
        command: [process.execPath, expect.stringContaining("server.js")],
        environment: {
          PAPER_READER_URL: "https://paper-reader-omega.vercel.app",
          PAPER_READER_TOKEN: "{env:PAPER_READER_TOKEN}",
        },
      });
      expect(logs.join("\n")).toContain("Paper Reader skill installed");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("merges into an existing opencode.json preserving other keys", () => {
    const merged = mergeOpencodeConfig(
      JSON.stringify({
        theme: "dark",
        mcp: { other: { type: "local", command: ["other"] } },
      }),
      "/tmp/paper-reader-mcp/dist/server.js",
    );
    expect(merged).toMatchObject({
      theme: "dark",
      mcp: {
        other: { type: "local", command: ["other"] },
        "paper-reader": {
          type: "local",
          environment: {
            PAPER_READER_URL: "https://paper-reader-omega.vercel.app",
          },
        },
      },
    });
    expect(mergeOpencodeConfig(null, "/tmp/server.js")).toMatchObject({
      mcp: { "paper-reader": { type: "local" } },
    });
  });

  it("rejects invalid opencode.json content", () => {
    expect(() => mergeOpencodeConfig("not json", "/tmp/server.js")).toThrow(
      /Invalid JSON/,
    );
    expect(() => mergeOpencodeConfig("[]", "/tmp/server.js")).toThrow(
      /must contain a JSON object/,
    );
    expect(() =>
      mergeOpencodeConfig(JSON.stringify({ mcp: 42 }), "/tmp/server.js"),
    ).toThrow(/"mcp" must be a JSON object/);
  });

  it("writes the merged entry with --opencode-path and reports --check", () => {
    const root = mkdtempSync(join(tmpdir(), "paper-reader-mcp-test-"));
    const logs: string[] = [];
    try {
      const configPath = join(root, "opencode.json");
      writeFileSync(
        configPath,
        JSON.stringify({ mcp: { keep: { type: "local" } } }),
      );

      const result = install({
        args: ["install", "--opencode-path", configPath],
        env: { PAPER_READER_SKILL_HOME: join(root, "skill") },
        log: (message) => logs.push(message),
      });

      expect(existsSync(join(result.target, "SKILL.md"))).toBe(true);
      const written = JSON.parse(readFileSync(configPath, "utf8")) as {
        mcp?: Record<string, unknown>;
      };
      expect(written.mcp?.keep).toEqual({ type: "local" });
      expect(written.mcp?.["paper-reader"]).toMatchObject({ type: "local" });
      expect(logs.join("\n")).toContain("Merged Paper Reader MCP config");

      const checkLogs: string[] = [];
      install({
        args: ["--check"],
        env: { PAPER_READER_SKILL_HOME: join(root, "skill") },
        log: (message) => checkLogs.push(message),
      });
      expect(checkLogs.join("\n")).toContain('"installed": true');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
