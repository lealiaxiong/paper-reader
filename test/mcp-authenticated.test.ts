import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/mcp-bridge", () => ({
  authenticateMcpRequest: vi.fn(async () => ({
    userId: "test-user",
    publisherId: "user:test-user",
  })),
}));

import { POST } from "@/app/api/mcp/route";

function post(body: unknown) {
  return POST(
    new NextRequest("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer mocked-test-token",
      },
      body: JSON.stringify(body),
    }),
  );
}

describe("hosted MCP route (authenticated)", () => {
  it("answers tools/list after auth (body is forwarded to the transport)", async () => {
    const res = await post({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: { tools?: { name: string }[] };
    };
    expect(body.result?.tools?.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "paper_format",
        "find_library_paper",
        "publish_paper",
        "publish_explanations",
      ]),
    );
  });

  it("answers find_library_paper via tools/call", async () => {
    const res = await post({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "find_library_paper", arguments: { arxivId: "2401.01234" } },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: { content?: { text?: string }[]; isError?: boolean };
    };
    expect(body.result?.isError).toBe(false);
    expect(body.result?.content?.[0]?.text).toBe("Not in library: 2401.01234");
  });

  it("answers paper_format via tools/call", async () => {
    const res = await post({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "paper_format", arguments: {} },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result?: { content?: { text?: string }[] };
    };
    expect(body.result?.content?.[0]?.text).toContain("Paper Reader publish payload");
    expect(body.result?.content?.[0]?.text).not.toContain("~/Documents/paper-reader/payloads");
    expect(body.result?.content?.[0]?.text).toContain("Call publish_paper immediately");
  });
});
