import type { ScoringRule } from "../../../domain/parse-sets";
import {
  checkResult,
  enabledSets,
  gamesComplete,
  gamesFit,
  overTargetText,
  setWinner,
  skippedSetsText,
  type ResultError,
  type SetInput,
} from "../../../domain/result-entry";

// The result form in the browser (ResultPanel.astro draws it), on its own
// page and inside the matches page's dialog: a scoreboard with one row per
// pair and one column per set (`data-set-line`), each column holding side
// A's input then side B's, so the DOM order (and Tab, and Android's "Next")
// goes A1, B1, A2, B2, A3, B3. Every rule comes from the shared pure code
// (src/domain/result-entry.ts over parse-sets.ts); the tournament's scoring
// reaches it as `data-best-of` and `data-targets` ("12,12,7"). Without
// JavaScript none of this runs: every input stays enabled and the server
// checks.
//
// - Only the sets that make sense take games (`enabledSets`): set 2 once
//   set 1 is valid, set 3 only at one set each. The others stay visible,
//   dimmed and disabled (so they are never posted), each described by why;
//   a disabled set that still holds games is named in one polite line,
//   "El set 3 no se va a guardar.", and kept as typed.
// - A set's winner shows bold, as on the match card (`setWinner`).
// - No side goes over its set's target (`gamesFit`): a keystroke or paste
//   that would ("13" in a set to 12, "8" in a set to 7) is undone, the
//   field keeps what it held, and a polite line says why ("El máximo en
//   este set es 12.") until the next accepted value or a few seconds. While
//   an Android keyboard composes, the check waits for `compositionend`.
//   The server still checks everything.
// - Focus moves on by itself, to the first empty field in A1, B1, A2, …
//   order, only when a field that was empty is complete and cannot grow
//   (`gamesComplete`: "8" or "12" in a set to 12, never a lone "1");
//   correcting a filled field never moves it. Focusing a field
//   selects what it holds, so typing replaces it. Enter (Android's "Next")
//   goes to the next field; on the last one ("done") it closes the
//   keyboard (deliberately: a hardware keyboard reaches "Guardar" with
//   Tab). Once the result has a winner, the keyboard closes too, so
//   "Guardar" shows.
// - On "Guardar", a refused result shows its errors under the scoreboard,
//   naming each set, and sends nothing.

/** The scoring the server wrote on the form. */
export function ruleOf(form: HTMLFormElement): ScoringRule {
  const bestOf = Number(form.dataset.bestOf);
  const targets = (form.dataset.targets ?? "").split(",").map(Number);
  return { mejorDe: bestOf, tantos: targets };
}

/** The set columns (`data-set-line`), in order. */
const linesOf = (form: HTMLFormElement) => [
  ...form.querySelectorAll<HTMLFieldSetElement>("[data-set-line]"),
];

const inputsOf = (line: HTMLElement) => [
  ...line.querySelectorAll<HTMLInputElement>("input[data-games]"),
];

/** Every set as typed, disabled ones included. */
export function readSets(form: HTMLFormElement): SetInput[] {
  return linesOf(form).map(line => {
    const [a, b] = inputsOf(line);
    return { a: a?.value ?? "", b: b?.value ?? "" };
  });
}

/**
 * Enables the sets that take games now and disables (dims) the rest, each
 * disabled one described by why (its `data-set-reason`), marks each set's
 * winner bold, says which disabled sets still hold games and so will not be
 * saved (kept, never cleared: the change before them may be a slip, such as
 * typing over "12"), and gives the last enabled input the keyboard's
 * "done". Returns how many sets are enabled.
 */
export function refreshSets(form: HTMLFormElement): number {
  const rule = ruleOf(form);
  const typed = readSets(form);
  const enabled = enabledSets(typed, rule);
  const lines = linesOf(form);
  const skipped: number[] = [];
  lines.forEach((line, index) => {
    const disabled = index >= enabled;
    line.disabled = disabled;
    const reason = line.querySelector<HTMLElement>("[data-set-reason]");
    const described = [
      `${line.id}-error`,
      ...(disabled && reason ? [reason.id] : []),
    ];
    line.setAttribute("aria-describedby", described.join(" "));
    if (disabled && (typed[index].a.trim() || typed[index].b.trim()))
      skipped.push(index + 1);
    const winner = setWinner(typed[index], rule.tantos[index]);
    const [a, b] = inputsOf(line);
    a?.toggleAttribute("data-won", winner === "a");
    b?.toggleAttribute("data-won", winner === "b");
  });
  const notice = form.querySelector<HTMLElement>("[data-skipped-sets]");
  const text = skippedSetsText(skipped);
  // Only on a change, so the polite announcement is not repeated.
  if (notice && notice.textContent !== text) notice.textContent = text;
  const open = lines.slice(0, enabled).flatMap(inputsOf);
  open.forEach((input, index) => {
    input.setAttribute(
      "enterkeyhint",
      index === open.length - 1 ? "done" : "next"
    );
  });
  return enabled;
}

/** The error slot of set `set` (1-based), under the scoreboard. */
const errorSlotOf = (form: HTMLFormElement, set: number) =>
  form.querySelector<HTMLElement>(`[data-set-error="${set}"]`);

/** One set's error, or none. */
function setLineError(
  form: HTMLFormElement,
  set: number,
  message: string | undefined
) {
  const slot = errorSlotOf(form, set);
  if (slot) {
    slot.textContent = message ? `Set ${set}: ${message}` : "";
    slot.hidden = !message;
  }
  const line = linesOf(form)[set - 1];
  for (const input of line ? inputsOf(line) : []) {
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
}

/**
 * Shows each error under the scoreboard (and clears the others). Returns
 * the first input to fix.
 */
export function showErrors(
  form: HTMLFormElement,
  errors: readonly ResultError[]
): HTMLInputElement | undefined {
  let first: HTMLInputElement | undefined;
  linesOf(form).forEach((line, index) => {
    const error = errors.find(e => e.set === index + 1);
    setLineError(form, index + 1, error?.message);
    if (error && !first) {
      first =
        inputsOf(line).find(input => input.value.trim() === "") ??
        inputsOf(line)[0];
    }
  });
  return first;
}

/** The result as the enabled sets hold it, checked as the server will. */
export function checkForm(form: HTMLFormElement) {
  const enabled = refreshSets(form);
  return checkResult(readSets(form).slice(0, enabled), ruleOf(form));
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

/** How long a refusal ("El máximo en este set es 12.") stays shown. */
const REFUSAL_SHOWN_MS = 4000;

/** The button that submits the result (not "Borrar resultado"). */
const SAVE_ACTION = "guardar";

const isGames = (target: EventTarget | null): target is HTMLInputElement =>
  target instanceof HTMLInputElement && target.hasAttribute("data-games");

/** The enabled games inputs, in order (A1, B1, A2, …). */
const openInputs = (form: HTMLFormElement) =>
  linesOf(form)
    .filter(line => !line.disabled)
    .flatMap(inputsOf);

/** The enabled games input after `input`, if any. */
function nextAfter(form: HTMLFormElement, input: HTMLInputElement) {
  const open = openInputs(form);
  return open[open.indexOf(input) + 1];
}

/**
 * Where focus goes after a complete value: the first empty enabled input in
 * A1, B1, A2, B2… order (B1 typed first goes back to A1), if any.
 */
const firstEmpty = (form: HTMLFormElement) =>
  openInputs(form).find(input => input.value.trim() === "");

/** Wires a result form: the sets follow what is typed; the checks run before sending. */
export function enhanceResultForm(
  form: HTMLFormElement,
  options: ResultFormOptions = {}
) {
  if (form.dataset.enhanced) return;
  form.dataset.enhanced = "true";
  refreshSets(form);
  /** Whether each input was empty when the user went into it. */
  const startedEmpty = new WeakMap<HTMLInputElement, boolean>();
  /** The last value of each input that fit its set's target. */
  const accepted = new WeakMap<HTMLInputElement, string>();

  form.addEventListener("focusin", event => {
    if (!isGames(event.target)) return;
    const input = event.target;
    startedEmpty.set(input, input.value === "");
    accepted.set(input, input.value);
    input.select();
  });
  const refusal = form.querySelector<HTMLElement>("[data-games-refusal]");
  let refusalTimer: ReturnType<typeof setTimeout> | undefined;
  /** Says (politely) why a digit did not appear, or clears the line. */
  const sayRefusal = (text: string) => {
    clearTimeout(refusalTimer);
    if (refusal && refusal.textContent !== text) refusal.textContent = text;
    if (text) refusalTimer = setTimeout(() => sayRefusal(""), REFUSAL_SHOWN_MS);
  };

  /** Keeps the value to go back to, when it fits (autofill, dictation). */
  const remember = (event: Event) => {
    if (!isGames(event.target)) return;
    const input = event.target;
    const index = linesOf(form).findIndex(line => line.contains(input));
    if (gamesFit(input.value, ruleOf(form).tantos[index]))
      accepted.set(input, input.value);
  };
  form.addEventListener("change", remember);
  form.addEventListener("focusout", remember);

  /** What a typed (or pasted, or composed) value does to the form. */
  const typed = (target: EventTarget | null) => {
    const line = (target as HTMLElement).closest<HTMLElement>(
      "[data-set-line]"
    );
    const index = line
      ? linesOf(form).indexOf(line as HTMLFieldSetElement)
      : -1;
    const rule = ruleOf(form);
    if (isGames(target)) {
      const input = target;
      const setTarget = rule.tantos[index];
      if (!gamesFit(input.value, setTarget)) {
        // Over the target: undo the keystroke or paste, caret where it
        // was, and say why. Nothing else happens (no advance, no blur).
        const before = accepted.get(input) ?? "";
        const caret =
          (input.selectionStart ?? input.value.length) -
          (input.value.length - before.length);
        input.value = before;
        const at = Math.max(0, Math.min(caret, input.value.length));
        input.setSelectionRange(at, at);
        sayRefusal(overTargetText(setTarget));
        return;
      }
      accepted.set(input, input.value);
      sayRefusal("");
    }
    const enabled = refreshSets(form);
    if (index >= 0) setLineError(form, index + 1, undefined);
    if (!isGames(target)) return;
    const input = target;
    // Still growing ("1" on the way to "10"): nothing moves yet, even if
    // the result already reads as a win (12-1).
    if (!gamesComplete(input.value.trim(), rule.tantos[index])) return;
    if (checkResult(readSets(form).slice(0, enabled), rule).ok) {
      // A winner with valid sets: close the keyboard, so "Guardar" shows.
      input.blur();
      return;
    }
    if (startedEmpty.get(input)) firstEmpty(form)?.focus();
  };
  form.addEventListener("input", event => {
    // Some Android keyboards send digits as a composition even on a
    // numeric field; changing the value mid-composition can duplicate
    // characters, so the check waits for `compositionend`.
    if ((event as InputEvent).isComposing) return;
    typed(event.target);
  });
  form.addEventListener("compositionend", event => typed(event.target));
  form.addEventListener("keydown", event => {
    if (event.key !== "Enter" || !isGames(event.target)) return;
    event.preventDefault();
    const input = event.target;
    const next =
      input.getAttribute("enterkeyhint") === "done"
        ? undefined
        : nextAfter(form, input);
    if (next) next.focus();
    else input.blur();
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
