import type { ScoringRule } from "../../../domain/parse-sets";
import {
  checkResult,
  visibleSets,
  type ResultError,
  type SetInput,
} from "../../../domain/result-entry";

// The result form in the browser (ResultPanel.astro draws it), on its own
// page and inside the matches page's dialog. It runs the same pure checks
// as the server (src/domain/result-entry.ts, over the parse-sets rules):
// the tournament's scoring reaches it as two attributes the server writes
// on the form, `data-best-of` and `data-targets` ("12,12,7"). Without
// JavaScript none of this runs: every set shows, and the server checks.
//
// - Only the sets needed until a winner is possible show (`visibleSets`);
//   the others are hidden and disabled, so they are never posted.
// - On "Guardar", a refused result shows its errors next to each set at
//   once and sends nothing.

/** The scoring the server wrote on the form. */
export function ruleOf(form: HTMLFormElement): ScoringRule {
  const bestOf = Number(form.dataset.bestOf);
  const targets = (form.dataset.targets ?? "").split(",").map(Number);
  return { mejorDe: bestOf, tantos: targets };
}

/** The set lines (`data-set-line`), in order. */
const linesOf = (form: HTMLFormElement) => [
  ...form.querySelectorAll<HTMLFieldSetElement>("[data-set-line]"),
];

const inputsOf = (line: HTMLElement) => [
  ...line.querySelectorAll<HTMLInputElement>("input[data-games]"),
];

/** Every set as typed, hidden ones included. */
export function readSets(form: HTMLFormElement): SetInput[] {
  return linesOf(form).map(line => {
    const [a, b] = inputsOf(line);
    return { a: a?.value ?? "", b: b?.value ?? "" };
  });
}

/** Shows the sets needed until a winner is possible; hides the rest. */
export function showNeededSets(form: HTMLFormElement): number {
  const shown = visibleSets(readSets(form), ruleOf(form));
  linesOf(form).forEach((line, index) => {
    const show = index < shown;
    line.hidden = !show;
    line.disabled = !show;
  });
  return shown;
}

/** One set line's error, or none. */
function setLineError(line: HTMLElement, message: string | undefined) {
  const slot = line.querySelector<HTMLElement>("[data-set-error]");
  if (slot) {
    slot.textContent = message ?? "";
    slot.hidden = !message;
  }
  for (const input of inputsOf(line)) {
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
}

/**
 * Shows each error next to its set (and clears the others). Returns the
 * first input to fix.
 */
export function showErrors(
  form: HTMLFormElement,
  errors: readonly ResultError[]
): HTMLInputElement | undefined {
  let first: HTMLInputElement | undefined;
  linesOf(form).forEach((line, index) => {
    const error = errors.find(e => e.set === index + 1);
    setLineError(line, error?.message);
    if (error && !first) {
      first =
        inputsOf(line).find(input => input.value.trim() === "") ??
        inputsOf(line)[0];
    }
  });
  return first;
}

/** The result as the visible sets hold it, checked as the server will. */
export function checkForm(form: HTMLFormElement) {
  const shown = showNeededSets(form);
  return checkResult(readSets(form).slice(0, shown), ruleOf(form));
}

export type ResultFormOptions = {
  /**
   * Called instead of the browser's submit once the result passes the
   * checks (or for any other button, such as "Borrar resultado"): the
   * dialog sends it with `fetch`. Without it the form submits as usual.
   */
  onSubmit?: (
    form: HTMLFormElement,
    submitter: HTMLButtonElement | null
  ) => void;
};

/** The button that submits the result (not "Borrar resultado"). */
const SAVE_ACTION = "guardar";

/** Wires a result form: the visible sets follow what is typed; the checks run before sending. */
export function enhanceResultForm(
  form: HTMLFormElement,
  options: ResultFormOptions = {}
) {
  if (form.dataset.enhanced) return;
  form.dataset.enhanced = "true";
  showNeededSets(form);
  form.addEventListener("input", event => {
    showNeededSets(form);
    const line = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-set-line]"
    );
    if (line) setLineError(line, undefined);
  });
  form.addEventListener("submit", event => {
    const submitter =
      (event as SubmitEvent).submitter instanceof HTMLButtonElement
        ? ((event as SubmitEvent).submitter as HTMLButtonElement)
        : null;
    const saving = !submitter || submitter.value === SAVE_ACTION;
    if (saving) {
      const check = checkForm(form);
      if (!check.ok) {
        event.preventDefault();
        showErrors(form, check.errors)?.focus();
        return;
      }
      showErrors(form, []);
    }
    if (options.onSubmit) {
      event.preventDefault();
      options.onSubmit(form, submitter);
    }
  });
}
