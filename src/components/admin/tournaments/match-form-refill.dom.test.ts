// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { matchCatalog } from "../../../server/admin/tournament-matches";
import { FAKE_MATCH_PAIRS } from "../../../tests/fake-matches";
import { FAKE_CATEGORIES } from "../../../tests/fake-pairs";
import { refillMatchForm, type ChangedField } from "./match-form-refill";

// `refillMatchForm` on a page shaped as MatchForm.astro draws it: the same
// names and `data-` hooks (the steps are fieldsets hidden and disabled
// together), with the server's first state passed in. Keep the two in step.

const catalog = matchCatalog("t", FAKE_CATEGORIES, FAKE_MATCH_PAIRS);

type Drawn = {
  mode: "new" | "edit";
  categoryId: string;
  stageId: string;
  zone: string;
  sideA: string;
  sideB: string;
  showZone: boolean;
  showSides: boolean;
};

const options = (values: string[], chosen: string) =>
  ["", ...values]
    .map(
      value =>
        `<option value="${value}"${value === chosen ? " selected" : ""}>${value}</option>`
    )
    .join("");

function draw(drawn: Drawn): HTMLFormElement {
  const step = (name: string, show: boolean, body: string) =>
    `<fieldset data-match-${name}${show ? "" : " hidden disabled"}>${body}</fieldset>`;
  document.body.innerHTML = `
    <form data-match-form data-mode="${drawn.mode}">
      <select name="categoryId">${options(["tercera", "cuarta"], drawn.categoryId)}</select>
      <select name="stageId">${options(["grupo", "semifinal", "final"], drawn.stageId)}</select>
      <div data-match-no-zones hidden><p data-no-zones-text></p><a href="#"></a></div>
      ${step("zone", drawn.showZone, `<select name="zone">${options(["A", "B"], drawn.zone)}</select>`)}
      <input name="scheduledAt" value="2027-02-13T21:30">
      ${step(
        "sides",
        drawn.showSides,
        `<select name="sideA">${options(["10", "11", "12", "20"], drawn.sideA)}</select>
         <select name="sideB">${options(["10", "11", "12", "20"], drawn.sideB)}</select>`
      )}
      ${step("note", drawn.showSides, `<input name="note" value="">`)}
    </form>`;
  return document.querySelector("form")!;
}

function selectOf(form: HTMLFormElement, name: string) {
  const field = form.elements.namedItem(name);
  if (!(field instanceof HTMLSelectElement)) throw new Error(name);
  return field;
}

function choose(form: HTMLFormElement, name: ChangedField, value: string) {
  selectOf(form, name).value = value;
  refillMatchForm(form, catalog, name);
}

const posted = (form: HTMLFormElement) => [...new FormData(form).keys()];

function expectHiddenStepsDisabled(form: HTMLFormElement) {
  for (const step of form.querySelectorAll("fieldset"))
    if (step.hidden) expect(step.disabled).toBe(true);
}

const NEW: Drawn = {
  mode: "new",
  categoryId: "",
  stageId: "",
  zone: "",
  sideA: "",
  sideB: "",
  showZone: false,
  showSides: false,
};

describe("refillMatchForm on the page", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("posts only the first step of a new match", () => {
    const form = draw(NEW);

    expectHiddenStepsDisabled(form);
    expect(posted(form)).toEqual(["categoryId", "stageId", "scheduledAt"]);
  });

  it("reveals the zone, then the pairs, posting no field of a hidden step", () => {
    const form = draw(NEW);

    choose(form, "categoryId", "tercera");
    choose(form, "stageId", "grupo");
    expectHiddenStepsDisabled(form);
    expect(posted(form)).toEqual([
      "categoryId",
      "stageId",
      "zone",
      "scheduledAt",
    ]);

    choose(form, "zone", "A");
    expectHiddenStepsDisabled(form);
    expect(posted(form)).toEqual([
      "categoryId",
      "stageId",
      "zone",
      "scheduledAt",
      "sideA",
      "sideB",
      "note",
    ]);
  });

  it("clears and hides the pairs again when the category changes to one without zones, with the zone A notice", () => {
    const form = draw({
      ...NEW,
      categoryId: "tercera",
      stageId: "grupo",
      zone: "A",
      sideA: "10",
      showZone: true,
      showSides: true,
    });

    choose(form, "categoryId", "cuarta");

    expectHiddenStepsDisabled(form);
    expect(posted(form)).toEqual(["categoryId", "stageId", "scheduledAt"]);
    expect(selectOf(form, "sideA").value).toBe("");
    const notice = form.querySelector<HTMLElement>("[data-match-no-zones]")!;
    expect(notice.hidden).toBe(false);
    expect(notice.querySelector("a")!.getAttribute("href")).toBe(
      "/admin/torneos/t/cuarta"
    );
  });

  it("keeps the pairs of an edit in sight and posted when the stage changes to Grupo with no zone", () => {
    const form = draw({
      mode: "edit",
      categoryId: "tercera",
      stageId: "semifinal",
      zone: "",
      sideA: "10",
      sideB: "11",
      showZone: false,
      showSides: true,
    });

    choose(form, "stageId", "grupo");

    expectHiddenStepsDisabled(form);
    const data = new FormData(form);
    expect(data.get("sideA")).toBe("10");
    expect(data.get("sideB")).toBe("11");
    expect(data.get("zone")).toBe("");
  });
});
