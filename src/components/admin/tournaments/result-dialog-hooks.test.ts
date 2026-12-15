import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { RETURN_PARAM, SIGN_IN_PATH } from "../../../server/auth/paths";
import { SIGN_IN } from "./result-dialog";

// The dialog's DOM test draws the matches page and the result screen's
// answers by hand. This ties that markup to the real sources: every `data-`
// hook the test draws, and every hook the dialog script looks for, must be
// written by the components and pages that draw them in production.

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const SOURCES = [
  "./MatchRow.astro",
  "./DayChip.astro",
  "./MissingToggle.astro",
  "./MatchFilterBar.astro",
  "./ResultDialog.astro",
  "./ResultPanel.astro",
  "./ResultSaved.astro",
  "./EmptyFilters.astro",
  "../../../pages/admin/torneos/[slug]/partidos/index.astro",
  "../../../pages/admin/torneos/[slug]/partidos/[match]/resultado.astro",
  "../../../server/access/responses.ts",
]
  .map(read)
  .join("\n");

const hooksIn = (source: string) =>
  new Set([...source.matchAll(/\bdata-([a-z][a-z-]*[a-z])\b/g)].map(m => m[1]));

describe("the result dialog's data- hooks", () => {
  it.each([
    ["the DOM test", "./result-dialog.dom.test.ts"],
    ["the dialog script", "./result-dialog.ts"],
  ])("are all written by the real markup (%s)", (_, file) => {
    const missing = [...hooksIn(read(file))].filter(
      hook => !SOURCES.includes(`data-${hook}`)
    );
    expect(missing).toEqual([]);
  });

  it("signs in on the real sign-in page and return parameter", () => {
    expect(SIGN_IN).toEqual({ path: SIGN_IN_PATH, returnParam: RETURN_PARAM });
  });
});

describe("the result screen without JavaScript", () => {
  it("draws no disabled set or input on the scoreboard (the script disables them)", () => {
    const panel = read("./ResultPanel.astro");
    const scoreboard = panel.slice(
      panel.indexOf("data-scoreboard"),
      panel.indexOf("data-set-error")
    );
    expect(scoreboard).toContain("data-set-line");
    // `disabled:opacity-40` is the dimmed style, not the attribute.
    expect(scoreboard).not.toMatch(/\bdisabled\b(?!:)/);
  });
});
