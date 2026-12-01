/**
 * Feature flags (M9). New paths are ON by default; a flag can disable any one
 * of them without taking the app down. Anonymous reading never depends on
 * these flags. Names are documented in `.env.example`.
 *
 * - `PDF_PANE`: the in-app PDF column (client-visible, so it must be a
 *   `NEXT_PUBLIC_` var to bake into the browser bundle).
 * - `BYOM_INGEST`: the publish/explanation write paths (server routes).
 * - `UPLOADS`, `SERVER_PDF`: reserved for M7/M8 — declared here so those
 *   milestones wire the same helper instead of inventing a new mechanism.
 */

export type FlagName = "PDF_PANE" | "BYOM_INGEST" | "UPLOADS" | "SERVER_PDF";

export const FLAG_ENV: Record<FlagName, string> = {
  PDF_PANE: "NEXT_PUBLIC_ENABLE_PDF_PANE",
  BYOM_INGEST: "ENABLE_BYOM_INGEST",
  UPLOADS: "ENABLE_UPLOADS",
  SERVER_PDF: "ENABLE_SERVER_PDF",
};

/** True unless explicitly set to "false" (default ON, kill-switch style). */
export function isEnabled(
  flag: FlagName,
  env: Partial<NodeJS.ProcessEnv> = process.env,
): boolean {
  const raw = env[FLAG_ENV[flag]];
  if (raw === undefined) return true;
  return raw !== "false";
}

export function isEnabledByName(
  raw: string | undefined,
): boolean {
  if (raw === undefined) return true;
  return raw !== "false";
}
