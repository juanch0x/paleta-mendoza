import { describe, expect, it } from "vitest";

// Source checks of the screens that correct a finished tournament (issue
// 30). Vitest 3 runs on Vite 6 and cannot load Astro 7's Vite 8 config, so
// .astro pages cannot be rendered here (see
// src/components/admin/ErrorSummary.test.ts); the HTML was checked against
// `astro dev` with local D1. These pin that the admin's note shows on the
// tournament, category and matches screens, that every form that saves a
// correction lists a refusal's problems, and that "Borrar resultado"
// follows the handler's `clearable`.

const sources = import.meta.glob<string>(
  [
    "../pages/admin/torneos/[[]slug]/index.astro",
    "../pages/admin/torneos/[[]slug]/[[]category].astro",
    "../pages/admin/torneos/[[]slug]/partidos/index.astro",
    "../pages/admin/torneos/[[]slug]/partidos/[[]match]/borrar.astro",
    "../components/admin/tournaments/*.astro",
  ],
  { query: "?raw", import: "default", eager: true }
);
const source = (path: string) => {
  const found = sources[path];
  if (found === undefined) throw new Error(`${path} not found`);
  return found;
};

describe("a finished tournament's screens for the admin", () => {
  it.each([
    [
      "../pages/admin/torneos/[slug]/index.astro",
      "result.view.screen.finishedNote",
    ],
    [
      "../pages/admin/torneos/[slug]/[category].astro",
      "result.view.finishedNote",
    ],
    [
      "../pages/admin/torneos/[slug]/partidos/index.astro",
      "result.view.finishedNote",
    ],
  ])("%s shows the finished note", (path, field) => {
    expect(source(path)).toContain(`<FinishedNote note={${field}} />`);
  });

  it("titles the note plainly, as a warning, not a lock", () => {
    const note = source("../components/admin/tournaments/FinishedNote.astro");
    expect(note).toContain('title="Este torneo terminó."');
    expect(note).toContain('tone="warning"');
  });

  it.each([
    "../components/admin/tournaments/PairForm.astro",
    "../components/admin/tournaments/MatchForm.astro",
    "../components/admin/tournaments/ResultPanel.astro",
    "../pages/admin/torneos/[slug]/partidos/[match]/borrar.astro",
  ])("%s lists the problems of a refused correction", path => {
    expect(source(path)).toMatch(
      /<FinishProblems\s+problems=\{view\.finishProblems\}/
    );
  });

  it("lists each problem under a title that says nothing was saved, focused on load", () => {
    const problems = source(
      "../components/admin/tournaments/FinishProblems.astro"
    );
    expect(problems).toContain("title={finishedRefusalTitle(problems.length)}");
    expect(problems).toContain("autofocus");
    expect(problems).toContain("<li>{problem}</li>");
  });

  it("shows Borrar resultado only when the handler says the result may be cleared", () => {
    const panel = source("../components/admin/tournaments/ResultPanel.astro");
    expect(panel).toContain("{view.clearable && (");
    expect(panel).not.toContain("{view.hasResult && (");
  });

  it("says on the match form what new sides do to the result", () => {
    const form = source("../components/admin/tournaments/MatchForm.astro");
    expect(form).toContain("el resultado se da vuelta con ellas");
    expect(form).toContain("antes de guardar te mostramos quién gana");
  });

  it("asks to confirm other pairs on a match with a result, posting the confirmed sides back", () => {
    const form = source("../components/admin/tournaments/MatchForm.astro");
    expect(form).toContain("{view.confirmSides.warning}");
    expect(form).toContain("name={CONFIRM_SIDES_FIELD}");
    expect(form).toContain("value={view.confirmSides.value}");
    expect(form).toContain('? "Sí, guardarlo así"');
  });
});
