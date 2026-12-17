import { describe, expect, it } from "vitest";

import {
  CLEAR_NOTICE_ACTION,
  LIVE_STATUS_FIELD_IDS,
  LIVE_STATUS_FIELDS,
} from "../server/admin/tournament-live-status";

// Source checks of the "Demora y aviso" page (issue 27). Vitest 3 runs on
// Vite 6 and cannot load Astro 7's Vite 8 config, so .astro pages cannot be
// rendered here (see src/components/admin/ErrorSummary.test.ts); the HTML
// was checked against `astro dev` with local D1 (PR #62). These pin that
// the page posts the fields the handler reads, that the error summary
// links reach the fields, and that "Borrar aviso" depends on a saved
// notice.

const page = Object.values(
  import.meta.glob<string>("../pages/admin/torneos/[[]slug]/demora.astro", {
    query: "?raw",
    import: "default",
    eager: true,
  })
)[0];

describe("the Demora y aviso page", () => {
  it("is found", () => {
    expect(page).toBeDefined();
  });

  it("names its fields with the names the handler reads", () => {
    expect(LIVE_STATUS_FIELDS).toEqual({
      delay: "demora",
      notice: "aviso",
      action: "accion",
    });
    expect(CLEAR_NOTICE_ACTION).toBe("borrar-aviso");
    expect(page).toContain("name={LIVE_STATUS_FIELDS.delay}");
    expect(page).toContain("name={LIVE_STATUS_FIELDS.notice}");
    expect(page).toContain("name={LIVE_STATUS_FIELDS.action}");
    expect(page).toContain("value={CLEAR_NOTICE_ACTION}");
  });

  it("gives each field the id the error summary links to", () => {
    expect(LIVE_STATUS_FIELD_IDS).toEqual({
      delay: "field-demora",
      notice: "field-aviso",
    });
    expect(page).toContain("fieldId: LIVE_STATUS_FIELD_IDS[error.field]");
    expect(page).toContain("id={LIVE_STATUS_FIELD_IDS.delay}");
    // The textarea's id is the notice's field id.
    expect(page).toContain("const noticeId = LIVE_STATUS_FIELD_IDS.notice;");
    expect(page).toMatch(/<textarea\s+id=\{noticeId\}/);
  });

  it("keeps the typed values in the fields", () => {
    expect(page).toContain("value={form.values.delay}");
    expect(page).toContain("set:text={form.values.notice}");
  });

  it("shows Borrar aviso, an outline button, only with a saved notice", () => {
    expect(page).toMatch(
      /\{form\.hasNotice && \(\s*<form method="post"[\s\S]*?<Button type="submit" variant="secondary">\s*Borrar aviso/
    );
    expect(page.match(/Borrar aviso\s*<\/Button>/g)).toHaveLength(1);
  });

  it("has one filled button, Guardar, and a numeric keyboard for the minutes", () => {
    // `Button` is filled unless `variant="secondary"`.
    const filled = [...page.matchAll(/<Button\b([^>]*)>/g)].filter(
      ([, attributes]) =>
        !attributes.includes('variant="secondary"') &&
        !attributes.includes("href=")
    );
    expect(filled.map(([tag]) => tag)).toEqual(['<Button type="submit">']);
    expect(page).toMatch(/<Button type="submit">\s*Guardar\s*<\/Button>/);
    expect(page).toContain('inputmode="numeric"');
  });

  it("takes digits only in the minutes, with a numeric keyboard and no type=number", () => {
    expect(page).toMatch(
      /<div data-digits-only>\s*<TextField\s+id=\{LIVE_STATUS_FIELD_IDS\.delay\}[^>]*inputmode="numeric"\s+pattern="\[0-9\]\*"/
    );
    expect(page).not.toContain('type="number"');
    // The script that drops non-digits on input, pasted text included.
    expect(page).toContain('"[data-digits-only] input"');
    expect(page).toContain('input.value.replace(/\\D/g, "")');
  });
});
