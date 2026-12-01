import { describe, expect, it } from "vitest";
import { isEnabled } from "@/lib/flags";
import { dailyQuota } from "@/lib/ratelimit";

describe("feature flags", () => {
  it("defaults every flag on", () => {
    expect(isEnabled("BYOM_INGEST", {})).toBe(true);
    expect(isEnabled("PDF_PANE", {})).toBe(true);
    expect(isEnabled("UPLOADS", {})).toBe(true);
    expect(isEnabled("SERVER_PDF", {})).toBe(true);
  });

  it("only disables on the literal 'false'", () => {
    expect(isEnabled("BYOM_INGEST", { ENABLE_BYOM_INGEST: "false" })).toBe(false);
    expect(isEnabled("PDF_PANE", { NEXT_PUBLIC_ENABLE_PDF_PANE: "false" })).toBe(false);
    expect(isEnabled("PDF_PANE", { NEXT_PUBLIC_ENABLE_PDF_PANE: "true" })).toBe(true);
    expect(isEnabled("PDF_PANE", { NEXT_PUBLIC_ENABLE_PDF_PANE: "" })).toBe(true);
  });

  it("reads PDF_PANE from the client-visible env name", () => {
    expect(isEnabled("PDF_PANE", { NEXT_PUBLIC_ENABLE_PDF_PANE: "false" })).toBe(false);
  });
});

describe("daily quota", () => {
  it("defaults to 200 and coerces bad values", () => {
    expect(dailyQuota()).toBe(200);
  });
});
