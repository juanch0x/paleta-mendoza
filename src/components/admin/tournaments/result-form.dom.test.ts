// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { enhanceResultForm } from "./result-form";

// The result form's scoreboard in the browser: which sets take games, and
// where the focus goes as games are typed. The markup mirrors
// ResultPanel.astro (a column per set, side A's input then side B's), with
// the federation scoring (best of 3, sets to 12, 12 and 7).

function draw(
  values: [string, string][] = [
    ["", ""],
    ["", ""],
    ["", ""],
  ]
) {
  document.body.innerHTML = `
    <form data-result-form data-best-of="3" data-targets="12,12,7">
      <div data-scoreboard>
        ${values
          .map(
            ([a, b], index) => `
          <fieldset id="set-${index + 1}" data-set-line="${index + 1}">
            <legend>Set ${index + 1}</legend>
            <input name="set${index + 1}a" value="${a}" data-games>
            <input name="set${index + 1}b" value="${b}" data-games>
          </fieldset>`
          )
          .join("")}
      </div>
      ${values.map((_, index) => `<p data-set-error="${index + 1}" hidden></p>`).join("")}
      <input name="note">
      <button type="submit" name="accion" value="guardar">Guardar</button>
    </form>`;
  const form = document.querySelector<HTMLFormElement>("form")!;
  return form;
}

const input = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const line = (set: number) =>
  document.querySelector<HTMLFieldSetElement>(`[data-set-line="${set}"]`)!;
const enabled = () =>
  [1, 2, 3].map(set => !line(set).disabled) as [boolean, boolean, boolean];

/** Types `value` one character at a time into `name`, as a keyboard does. */
function typeInto(name: string, value: string) {
  const field = input(name);
  if (document.activeElement !== field) field.focus();
  field.value = "";
  for (const character of value) {
    field.value += character;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

let form: HTMLFormElement;

beforeEach(() => {
  form = draw();
  enhanceResultForm(form);
});

describe("which sets take games", () => {
  it("shows every set, and enables set 2 only after a valid set 1", () => {
    expect(enabled()).toEqual([true, false, false]);
    expect(line(2).hidden).toBe(false);

    typeInto("set1a", "11");
    typeInto("set1b", "8");
    expect(enabled()).toEqual([true, false, false]);

    typeInto("set1a", "12");
    expect(enabled()).toEqual([true, true, false]);
  });

  it("enables set 3 only at one set each", () => {
    typeInto("set1a", "12");
    typeInto("set1b", "8");
    typeInto("set2a", "12");
    typeInto("set2b", "9");
    expect(enabled()).toEqual([true, true, false]);

    typeInto("set2a", "9");
    typeInto("set2b", "12");
    expect(enabled()).toEqual([true, true, true]);
  });

  it("marks each set's winner bold, as on the card", () => {
    typeInto("set1a", "12");
    typeInto("set1b", "8");
    expect(input("set1a").hasAttribute("data-won")).toBe(true);
    expect(input("set1b").hasAttribute("data-won")).toBe(false);
  });

  it("gives the keyboard's done key to the last input that takes games", () => {
    expect(input("set1a").getAttribute("enterkeyhint")).toBe("next");
    expect(input("set1b").getAttribute("enterkeyhint")).toBe("done");
    typeInto("set1a", "12");
    typeInto("set1b", "8");
    expect(input("set1b").getAttribute("enterkeyhint")).toBe("next");
    expect(input("set2b").getAttribute("enterkeyhint")).toBe("done");
  });
});

describe("where the focus goes", () => {
  it("waits on a lone 1, which could still be 10, 11 or 12", () => {
    typeInto("set1a", "1");
    expect(document.activeElement).toBe(input("set1a"));
  });

  it("moves on after 12, and after a single 8", () => {
    typeInto("set1a", "12");
    expect(document.activeElement).toBe(input("set1b"));
    typeInto("set1b", "8");
    expect(document.activeElement).toBe(input("set2a"));
  });

  it("goes A then B of each set, then on to the next set", () => {
    typeInto("set1a", "8");
    expect(document.activeElement).toBe(input("set1b"));
    typeInto("set1b", "12");
    expect(document.activeElement).toBe(input("set2a"));
    typeInto("set2a", "12");
    expect(document.activeElement).toBe(input("set2b"));
  });

  it("never moves on when correcting a field that already had games", () => {
    form = draw([
      ["12", "8"],
      ["", ""],
      ["", ""],
    ]);
    enhanceResultForm(form);

    typeInto("set1b", "9");

    expect(document.activeElement).toBe(input("set1b"));
  });

  it("selects what a field holds on focus, so typing replaces it", () => {
    form = draw([
      ["12", "8"],
      ["", ""],
      ["", ""],
    ]);
    enhanceResultForm(form);

    input("set1a").focus();

    const field = input("set1a");
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 2]);
  });

  it("closes the keyboard once the result has a winner", () => {
    typeInto("set1a", "12");
    typeInto("set1b", "8");
    typeInto("set2a", "12");
    typeInto("set2b", "1");
    // "1" could still be 10: nothing moves yet.
    expect(document.activeElement).toBe(input("set2b"));
    typeInto("set2b", "10");
    expect(document.activeElement).toBe(document.body);
  });

  it("goes to the next field on Enter, and closes the keyboard on the last one", () => {
    input("set1a").focus();
    input("set1a").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
    expect(document.activeElement).toBe(input("set1b"));
    input("set1b").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
    );
    expect(document.activeElement).toBe(document.body);
  });
});

describe("without JavaScript", () => {
  it("leaves every set's input enabled until the script runs", () => {
    draw();
    expect(
      [...document.querySelectorAll<HTMLInputElement>("input[data-games]")].map(
        field => field.disabled
      )
    ).toEqual([false, false, false, false, false, false]);
  });
});
