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

/**
 * The source of the `<div>` that carries `attribute`, up to its own closing
 * tag (nested `<div>`s counted), so markup elsewhere never counts.
 */
function elementWith(source: string, attribute: string): string {
  const start = source.lastIndexOf("<div", source.indexOf(attribute));
  const tags = /<div\b|<\/div>/g;
  tags.lastIndex = start;
  let depth = 0;
  for (let tag = tags.exec(source); tag; tag = tags.exec(source)) {
    depth += tag[0] === "</div>" ? -1 : 1;
    if (depth === 0) return source.slice(start, tags.lastIndex);
  }
  throw new Error(`no closing tag for ${attribute}`);
}

describe("the result screen without JavaScript", () => {
  it("draws no disabled set or input on the scoreboard (the script disables them)", () => {
    const scoreboard = elementWith(
      read("./ResultPanel.astro"),
      "data-scoreboard"
    );
    expect(scoreboard).toContain("data-set-line");
    expect(scoreboard).toContain("data-games");
    // `disabled:opacity-40` is the dimmed style, not the attribute.
    expect(scoreboard).not.toMatch(/\bdisabled\b(?!:)/);
  });
});
