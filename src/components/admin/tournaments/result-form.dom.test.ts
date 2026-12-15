// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { disabledSetReason } from "../../../domain/result-entry";
import { enhanceResultForm } from "./result-form";

// The result form's scoreboard in the browser: which sets take games, and
// where the focus goes as games are typed. The markup mirrors
// ResultPanel.astro (a column per set, side A's input then side B's, with
// the same input attributes, the sr-only reason of each later set, the
// error slots and the "not saved" line). By default the federation scoring:
// best of 3, sets to 12, 12 and 7.

const SIDES = ["Ana Díaz / Beto Paz", "Caro Sosa / Dani Gil"];

function draw(
  values: [string, string][] = [
    ["", ""],
    ["", ""],
    ["", ""],
  ],
  targets: number[] = [12, 12, 7]
) {
  const bestOf = targets.length;
  const rule = { mejorDe: bestOf, tantos: targets };
  const field = (set: number, side: "a" | "b", value: string, last: boolean) =>
    `<input id="set${set}${side}" name="set${set}${side}" value="${value}"
      type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3"
      autocomplete="off" enterkeyhint="${last ? "done" : "next"}"
      aria-label="${SIDES[side === "a" ? 0 : 1]}, set ${set} (a ${targets[set - 1]})" data-games>`;
  document.body.innerHTML = `
    <form data-result-form data-best-of="${bestOf}" data-targets="${targets.join(",")}">
      <div data-scoreboard>
        ${values
          .map(([a, b], index) => {
            const set = index + 1;
            const last = set === values.length;
            return `
          <fieldset id="set-${set}" data-set-line="${set}" aria-describedby="set-${set}-error">
            <legend>Set ${set}</legend>
            ${set > 1 ? `<span id="set-${set}-reason" data-set-reason>${disabledSetReason(set, rule)}</span>` : ""}
            <span aria-hidden="true"><span>Set ${set}</span><span>a ${targets[set - 1]}</span></span>
            ${field(set, "a", a, false)}
            ${field(set, "b", b, last)}
          </fieldset>`;
          })
          .join("")}
      </div>
      ${values.map((_, index) => `<p id="set-${index + 1}-error" data-set-error="${index + 1}" hidden></p>`).join("")}
      <p data-skipped-sets aria-live="polite"></p>
      <p data-games-refusal aria-live="polite"></p>
      <input name="note">
      <button type="submit" name="accion" value="guardar">Guardar</button>
    </form>`;
  const form = document.querySelector<HTMLFormElement>("form")!;
  enhanceResultForm(form);
  return form;
}

const input = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const line = (set: number) =>
  document.querySelector<HTMLFieldSetElement>(`[data-set-line="${set}"]`)!;
const enabled = (sets = 3) =>
  Array.from({ length: sets }, (_, index) => !line(index + 1).disabled);
const skippedLine = () =>
  document.querySelector<HTMLElement>("[data-skipped-sets]")!.textContent;
const refusalLine = () =>
  document.querySelector<HTMLElement>("[data-games-refusal]")!.textContent;

/**
 * One key as a keyboard types it into `name`: the character replaces the
 * selection (or goes in at the caret), then an `input` event.
 */
function press(name: string, character: string) {
  const field = input(name);
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  field.value =
    field.value.slice(0, start) + character + field.value.slice(end);
  field.setSelectionRange(start + 1, start + 1);
  field.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      inputType: "insertText",
      data: character,
    })
  );
}

/** Backspace in `name`: removes the selection, or the character before the caret. */
function backspace(name: string) {
  const field = input(name);
  const end = field.selectionEnd ?? field.value.length;
  const start =
    field.selectionStart !== end
      ? (field.selectionStart ?? end)
      : Math.max(0, end - 1);
  field.value = field.value.slice(0, start) + field.value.slice(end);
  field.setSelectionRange(start, start);
  field.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      inputType: "deleteContentBackward",
    })
  );
}

/** Goes into `name`, which selects what it holds, as tapping it does. */
function enterField(name: string) {
  const field = input(name);
  if (document.activeElement !== field) field.focus();
  else field.select();
}

/**
 * Types `value` into `name` one key at a time, as a person does: tapping
 * the field selects what it holds, so the first key replaces it.
 */
function typeInto(name: string, value: string) {
  enterField(name);
  for (const character of value) press(name, character);
}

/** Pastes `value` into `name` in one go, replacing what focus selected. */
function pasteInto(name: string, value: string) {
  enterField(name);
  const field = input(name);
  const start = field.selectionStart ?? 0;
  const end = field.selectionEnd ?? field.value.length;
  field.value = field.value.slice(0, start) + value + field.value.slice(end);
  field.setSelectionRange(start + value.length, start + value.length);
  field.dispatchEvent(
    new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" })
  );
}

const enter = (name: string) =>
  input(name).dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
  );

beforeEach(() => {
  draw();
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

  it("tells screen readers why a set is disabled, and drops it once enabled", () => {
    expect(line(2).getAttribute("aria-describedby")).toBe(
      "set-2-error set-2-reason"
    );
    expect(document.getElementById("set-2-reason")?.textContent).toBe(
      "Se habilita al terminar el set 1"
    );
    expect(document.getElementById("set-3-reason")?.textContent).toBe(
      "Solo si quedan 1 a 1"
    );

    typeInto("set1a", "12");
    typeInto("set1b", "8");

    expect(line(2).getAttribute("aria-describedby")).toBe("set-2-error");
    expect(line(3).getAttribute("aria-describedby")).toBe(
      "set-3-error set-3-reason"
    );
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

  it("follows a non-default scoring: best of 1 to 9", () => {
    draw([["", ""]], [9]);
    expect(enabled(1)).toEqual([true]);

    typeInto("set1a", "9");
    expect(document.activeElement).toBe(input("set1b"));
    typeInto("set1b", "4");
    // 9-4 wins the match: the keyboard closes.
    expect(document.activeElement).toBe(document.body);
  });
});

describe("sets that will not be saved", () => {
  /** A stored 12-5, 5-12, 12-3. */
  const stored: [string, string][] = [
    ["12", "5"],
    ["5", "12"],
    ["12", "3"],
  ];

  it("keeps a disabled set's games and says, politely, that it will not be saved", () => {
    draw(stored);
    expect(skippedLine()).toBe("");

    // Set 1 becomes 5-12: B won 2-0, so set 3 no longer plays.
    typeInto("set1a", "5");
    typeInto("set1b", "12");

    expect(enabled()).toEqual([true, true, false]);
    expect(input("set3a").value).toBe("12");
    expect(skippedLine()).toBe("El set 3 no se va a guardar.");
    expect(
      document.querySelector("[data-skipped-sets]")?.getAttribute("aria-live")
    ).toBe("polite");
    // The form posts without them.
    const posted = new FormData(document.querySelector("form")!);
    expect(posted.has("set3a")).toBe(false);
    expect(posted.has("set3b")).toBe(false);
  });

  it("names both sets while typing over set 1, and clears the line once it applies no more", () => {
    draw(stored);

    // Mid-edit: "1" on the way to "12" leaves set 1 unfinished.
    typeInto("set1a", "1");
    expect(skippedLine()).toBe("Los sets 2 y 3 no se van a guardar.");
    expect(input("set2a").value).toBe("5");

    typeInto("set1a", "12");
    expect(skippedLine()).toBe("");
  });
});

describe("games over the set's target", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("refuses a 13 in a set to 12, keeping the 1, caret after it", () => {
    typeInto("set1a", "13");
    expect(input("set1a").value).toBe("1");
    expect(input("set1a").selectionStart).toBe(1);
    expect(document.activeElement).toBe(input("set1a"));
  });

  it("refuses an 8 in a set to 7, keeping what the field held", () => {
    draw([
      ["12", "8"],
      ["8", "12"],
      ["", ""],
    ]);
    typeInto("set3a", "8");
    expect(input("set3a").value).toBe("");

    typeInto("set3a", "5");
    typeInto("set3a", "9");
    expect(input("set3a").value).toBe("5");
  });

  it("rejects a pasted 15, and the field keeps its previous value", () => {
    typeInto("set1a", "9");
    pasteInto("set1a", "15");
    expect(input("set1a").value).toBe("9");
  });

  it("rejects a paste over a selected value when it is over the target", () => {
    draw([
      ["12", "8"],
      ["", ""],
      ["", ""],
    ]);
    pasteInto("set1b", "20");
    expect(input("set1b").value).toBe("8");
    pasteInto("set1b", "10");
    expect(input("set1b").value).toBe("10");
  });

  it("still takes 12 and 10 in a set to 12", () => {
    typeInto("set1a", "12");
    expect(input("set1a").value).toBe("12");
    typeInto("set1b", "10");
    expect(input("set1b").value).toBe("10");
    expect(enabled()).toEqual([true, true, false]);
  });

  it("overtyping a selected 12: 1 waits, 3 is refused, 0 makes 10 (a correction, so focus stays)", () => {
    draw([
      ["12", "8"],
      ["", ""],
      ["", ""],
    ]);
    enterField("set1a");
    press("set1a", "1");
    expect(input("set1a").value).toBe("1");
    press("set1a", "3");
    expect(input("set1a").value).toBe("1");
    expect(document.activeElement).toBe(input("set1a"));
    press("set1a", "0");
    expect(input("set1a").value).toBe("10");
    // The field held games when entered: correcting it never moves on.
    expect(document.activeElement).toBe(input("set1a"));
  });

  it("in an empty field: 1 waits, 3 is refused, 0 makes 10 and moves on", () => {
    enterField("set1a");
    press("set1a", "1");
    press("set1a", "3");
    expect(input("set1a").value).toBe("1");
    expect(document.activeElement).toBe(input("set1a"));
    press("set1a", "0");
    expect(input("set1a").value).toBe("10");
    expect(document.activeElement).toBe(input("set1b"));
  });

  it("a refused key never moves on nor closes the keyboard, even next to a win", () => {
    draw([
      ["12", "8"],
      ["12", ""],
      ["", ""],
    ]);
    enterField("set2b");
    press("set2b", "1");
    press("set2b", "5");
    expect(input("set2b").value).toBe("1");
    expect(document.activeElement).toBe(input("set2b"));
    press("set2b", "9");
    expect(input("set2b").value).toBe("1");
    expect(document.activeElement).toBe(input("set2b"));
  });

  it("takes a backspace, then a retyped digit", () => {
    typeInto("set1a", "11");
    enterField("set1a");
    input("set1a").setSelectionRange(2, 2);
    backspace("set1a");
    expect(input("set1a").value).toBe("1");
    press("set1a", "3");
    expect(input("set1a").value).toBe("1");
    press("set1a", "2");
    expect(input("set1a").value).toBe("12");
  });

  it("says politely why the digit did not appear, and clears it on the next accepted key", () => {
    expect(refusalLine()).toBe("");
    typeInto("set1a", "13");
    expect(refusalLine()).toBe("El máximo en este set es 12.");
    expect(
      document.querySelector("[data-games-refusal]")!.getAttribute("aria-live")
    ).toBe("polite");
    press("set1a", "0");
    expect(refusalLine()).toBe("");
  });

  it("names the set's own target, and clears the line after a few seconds", () => {
    vi.useFakeTimers();
    draw([
      ["12", "8"],
      ["8", "12"],
      ["", ""],
    ]);
    typeInto("set3a", "9");
    expect(refusalLine()).toBe("El máximo en este set es 7.");
    vi.advanceTimersByTime(5000);
    expect(refusalLine()).toBe("");
  });

  it("waits for the end of a keyboard's composition before refusing", () => {
    const field = input("set1a");
    enterField("set1a");
    field.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true })
    );
    field.value = "1";
    field.dispatchEvent(
      new InputEvent("input", { bubbles: true, isComposing: true, data: "1" })
    );
    field.value = "13";
    field.dispatchEvent(
      new InputEvent("input", { bubbles: true, isComposing: true, data: "13" })
    );
    expect(field.value).toBe("13");
    expect(refusalLine()).toBe("");

    field.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "13" })
    );
    expect(field.value).toBe("");
    expect(refusalLine()).toBe("El máximo en este set es 12.");
  });

  it("goes back to a value set by autofill or dictation, not an older one", () => {
    typeInto("set1a", "9");
    const field = input("set1a");
    field.focus();
    // Dictation fills the field without a keystroke, then says "change".
    field.value = "11";
    field.dispatchEvent(new Event("change", { bubbles: true }));
    field.setSelectionRange(2, 2);
    press("set1a", "5");
    expect(field.value).toBe("11");
  });
});

describe("where the focus goes", () => {
  it("waits on a lone 1, which could still be 10, 11 or 12", () => {
    typeInto("set1a", "1");
    expect(document.activeElement).toBe(input("set1a"));
  });

  it("moves on after a lone 1 in a set to 7", () => {
    typeInto("set1a", "12");
    typeInto("set1b", "8");
    typeInto("set2a", "8");
    typeInto("set2b", "12");
    expect(document.activeElement).toBe(input("set3a"));

    typeInto("set3a", "1");

    expect(document.activeElement).toBe(input("set3b"));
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

  it("goes back to an empty partner first: B1 typed before A1 moves to A1", () => {
    typeInto("set1b", "8");
    expect(document.activeElement).toBe(input("set1a"));
  });

  it("never moves on when correcting a field that already had games", () => {
    draw([
      ["12", "8"],
      ["", ""],
      ["", ""],
    ]);

    typeInto("set1b", "9");

    expect(document.activeElement).toBe(input("set1b"));
  });

  it("selects what a field holds on focus, so typing replaces it", () => {
    draw([
      ["12", "8"],
      ["", ""],
      ["", ""],
    ]);

    input("set1a").focus();

    const field = input("set1a");
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 2]);
  });

  it("moves on after pasting 12 into an empty field, but not over a filled one, nor after letters", () => {
    pasteInto("set1a", "12");
    expect(document.activeElement).toBe(input("set1b"));

    draw([
      ["8", ""],
      ["", ""],
      ["", ""],
    ]);
    pasteInto("set1a", "12");
    expect(document.activeElement).toBe(input("set1a"));

    draw();
    pasteInto("set1a", "ab");
    expect(document.activeElement).toBe(input("set1a"));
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

  it("keeps the keyboard open while a field is incomplete, even if the result already reads as a win", () => {
    draw([
      ["12", "8"],
      ["12", "10"],
      ["", ""],
    ]);

    // Correcting 10 to 11: "1" alone already makes 12-1, a winning set.
    typeInto("set2b", "1");

    expect(document.activeElement).toBe(input("set2b"));
  });

  it("goes to the next field on Enter", () => {
    input("set1a").focus();
    enter("set1a");
    expect(document.activeElement).toBe(input("set1b"));
  });

  it("closes the keyboard on Enter in the last field that takes games (on purpose: Tab reaches Guardar)", () => {
    typeInto("set1a", "12");
    typeInto("set1b", "8");
    input("set2b").focus();
    expect(input("set2b").getAttribute("enterkeyhint")).toBe("done");

    enter("set2b");

    expect(document.activeElement).toBe(document.body);
  });
});
