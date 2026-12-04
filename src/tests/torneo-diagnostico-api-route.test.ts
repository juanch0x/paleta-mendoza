import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("diagnostic API route", () => {
  it("is rendered on demand and delegates to the diagnostics handler", async () => {
    const route = await readFile(
      new URL("../pages/api/torneo-diagnostico.ts", import.meta.url),
      "utf8"
    );

    expect(route).toContain("export const prerender = false;");
    expect(route).toContain('import { env } from "cloudflare:workers";');
    expect(route).toContain("handleTournamentDiagnostics({ env, request })");
  });
});
