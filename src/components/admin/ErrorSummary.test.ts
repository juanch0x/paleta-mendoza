import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

// Source checks: Vitest 3 runs on Vite 6 and cannot load Astro 7's Vite 8
// config, so .astro components cannot be rendered here with the Container
// API. The rendered HTML was checked against `astro dev` (see PR #32).

const source = (file: string) =>
  readFile(new URL(file, import.meta.url), "utf8");

describe("ErrorSummary", () => {
  it("renders its focused alert only when there are errors", async () => {
    const summary = await source("./ErrorSummary.astro");
    const markup = summary.slice(summary.lastIndexOf("---") + 3).trim();

    // The whole template is one `errors.length > 0 && (...)` expression, so
    // without errors nothing renders and nothing takes focus.
    expect(markup).toMatch(/^\{\s*errors\.length > 0 && \(\s*<Alert\b/);
    expect(markup).toMatch(/\)\s*\}$/);
    expect(markup).toMatch(/<Alert[^>]*\bautofocus\b[^>]*>/);
  });

  it("makes an autofocused alert focusable and named by its title", async () => {
    const alert = await source("./Alert.astro");

    expect(alert).toContain('tabindex={autofocus || id ? "-1" : undefined}');
    expect(alert).toContain("autofocus={autofocus}");
    expect(alert).toContain(
      "aria-labelledby={autofocus ? titleId : undefined}"
    );
  });
});
