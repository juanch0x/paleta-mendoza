import {
  FRAGMENT_HEADER,
  FRAGMENT_VALUE,
} from "../../../server/admin/result-fragment";
import { enhanceResultForm } from "./result-form";

// The matches page's result dialog (ResultDialog.astro), a progressive
// enhancement: without JavaScript (or without `<dialog>`), a card is a
// plain link to its result screen. With it, a tap on a card opens a native
// modal `<dialog>` over the list and loads the result screen into it: the
// page is fetched and only its panel (`[data-result-panel]`, drawn by
// ResultPanel.astro) is kept, so the dialog and the page show the same
// server-rendered markup and there is no second template to keep in step.
//
// - Back (Android's button or the browser's) closes the dialog instead of
//   leaving the list: opening it pushes a history entry, and a capturing
//   `popstate` listener closes the dialog and stops Astro's router from
//   re-rendering the list for that entry.
// - Saving: the browser checks first (result-form.ts, the same pure rules
//   as the server), then the form is sent with `fetch` while the dialog
//   says "Guardando…" with its inputs disabled. Nothing changes in the list
//   before the server answers (no optimistic update). The answer is the
//   saved card, its day chip and the "Falta resultado" toggle, all rendered
//   by the server (ResultSaved.astro); they replace their twins in the
//   list, the dialog closes, and the next match to load gets the focus.
//   When none is left, the success notice shows at the top.
// - A refusal (a conflict, a check the server repeats, a network error)
//   keeps the dialog open with the message and what was typed.

/** The key of the dialog's history entry in `history.state`. */
const ENTRY_KEY = "resultDialog";

export const DIALOG_MESSAGES = {
  loading: "Cargando…",
  saving: "Guardando…",
  openFailed:
    "No pudimos abrir el partido. Revisá tu conexión y volvé a intentar.",
  saveFailed:
    "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar «Guardar».",
} as const;

/** The token of the history entry the open dialog pushed, if any. */
let openEntry: string | undefined;
let listening = false;

const dialogOf = () =>
  document.querySelector<HTMLDialogElement>("[data-result-dialog]");

/** What to do once the dialog has closed (focus the next match). */
let afterClose: (() => void) | undefined;

function closeNow(dialog: HTMLDialogElement) {
  if (dialog.open) dialog.close();
  const then = afterClose;
  afterClose = undefined;
  then?.();
}

/**
 * Closes the dialog. While it has its history entry, going back pops it
 * (the `popstate` listener closes the dialog), so Back and "Cancelar" leave
 * history as it was before the dialog opened.
 */
function requestClose(dialog: HTMLDialogElement, then?: () => void) {
  afterClose = then;
  if (openEntry !== undefined) history.back();
  else closeNow(dialog);
}

/**
 * Runs before Astro's router (capture, on `window`): leaving the dialog's
 * entry closes the dialog and is not a navigation; landing on a stale entry
 * of a closed dialog (Forward) stays on the list as it is.
 */
function onPopState(event: PopStateEvent) {
  const dialog = dialogOf();
  if (!dialog) return;
  const token = (history.state as Record<string, unknown> | null)?.[ENTRY_KEY];
  if (openEntry !== undefined) {
    if (token === openEntry) return;
    openEntry = undefined;
    event.stopImmediatePropagation();
    closeNow(dialog);
    return;
  }
  if (token !== undefined) event.stopImmediatePropagation();
}

const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");

/** Sets up the dialog of the matches page; run on every `astro:page-load`. */
export function setUpResultDialog() {
  openEntry = undefined;
  afterClose = undefined;
  const dialog = dialogOf();
  const list = document.querySelector<HTMLElement>("[data-match-list]");
  if (!dialog || !list || typeof dialog.showModal !== "function") return;
  if (!listening) {
    window.addEventListener("popstate", onPopState, { capture: true });
    listening = true;
  }
  const slot = dialog.querySelector<HTMLElement>("[data-result-slot]")!;
  const status = dialog.querySelector<HTMLElement>("[data-result-status]")!;
  const say = (text: string) => {
    status.textContent = text;
    status.hidden = text === "";
  };

  /** Keeps the dialog within what the keyboard leaves of the screen. */
  const fit = () => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    dialog.style.maxHeight = `${viewport.height}px`;
    const active = document.activeElement;
    if (active instanceof HTMLElement && dialog.contains(active))
      active.scrollIntoView({ block: "nearest" });
  };

  /** Puts a panel (from a fetched page) in the dialog and wires it. */
  function show(panel: Element) {
    slot.replaceChildren(document.importNode(panel, true));
    say("");
    wire();
    const alert = slot.querySelector<HTMLElement>("[autofocus]");
    const invalid = slot.querySelector<HTMLElement>('[aria-invalid="true"]');
    const first = slot.querySelector<HTMLElement>(
      "fieldset:not([hidden]) input[data-games]"
    );
    (alert ?? invalid ?? first)?.focus();
  }

  /** Loads the result screen `href` into the dialog. */
  async function load(href: string) {
    slot.replaceChildren();
    say(DIALOG_MESSAGES.loading);
    let panel: Element | null = null;
    try {
      const response = await fetch(href, { credentials: "same-origin" });
      panel = parse(await response.text()).querySelector("[data-result-panel]");
    } catch {
      panel = null;
    }
    if (panel) {
      show(panel);
      return;
    }
    // Not a result screen (refused, signed out, offline): say so, and offer
    // the screen itself.
    say(DIALOG_MESSAGES.openFailed);
    const link = document.createElement("a");
    link.href = href;
    link.textContent = "Abrir el partido";
    link.className =
      "text-accent mt-3 inline-flex min-h-11 items-center text-lg font-semibold underline underline-offset-4";
    slot.replaceChildren(link);
  }

  function open(href: string) {
    if (!dialog!.open) {
      dialog!.showModal();
      openEntry = String(Date.now());
      history.pushState(
        { ...(history.state as object | null), [ENTRY_KEY]: openEntry },
        ""
      );
      window.visualViewport?.addEventListener("resize", fit);
      fit();
    }
    void load(href);
  }

  /** Swaps the server's saved card, chip and toggle into the list. */
  function applySaved(saved: HTMLElement, matchId: string) {
    const card = saved.querySelector("[data-saved-card] > li");
    if (!card) {
      window.location.assign(saved.dataset.list ?? window.location.href);
      return;
    }
    const current = list!.querySelector(`[data-match-id="${matchId}"]`);
    if (current) {
      if (saved.dataset.listed === "false") {
        const group = current.closest("section");
        current.remove();
        if (group && !group.querySelector("[data-match-row]")) group.remove();
      } else {
        current.replaceWith(document.importNode(card, true));
      }
    }
    const chip = saved.querySelector("[data-saved-chip] > li");
    const day = chip?.getAttribute("data-day-item");
    if (chip && day)
      document
        .querySelector(`[data-day-strip] [data-day-item="${day}"]`)
        ?.replaceWith(document.importNode(chip, true));
    const toggleSlot = saved.querySelector("[data-missing-slot]");
    const pageSlot = document.querySelector(
      "[data-match-filters] [data-missing-slot]"
    );
    if (toggleSlot && pageSlot)
      pageSlot.replaceChildren(
        ...[...toggleSlot.childNodes].map(node =>
          document.importNode(node, true)
        )
      );

    const next = saved.dataset.next;
    const notice = saved.querySelector("[data-saved-notice] > *");
    requestClose(dialog!, () => {
      if (next) {
        const target = list!.querySelector<HTMLElement>(
          `[data-match-id="${next}"] [data-result-link]`
        );
        target?.scrollIntoView({ block: "center" });
        target?.focus({ preventScroll: true });
        return;
      }
      if (saved.dataset.outcome === "saved" && notice) {
        const notices = document.querySelector("[data-result-notices]");
        notices?.replaceChildren(document.importNode(notice, true));
        const shown = notices?.firstElementChild as HTMLElement | null;
        shown?.scrollIntoView({ block: "start" });
        shown?.focus({ preventScroll: true });
        return;
      }
      list!
        .querySelector<HTMLElement>(
          `[data-match-id="${matchId}"] [data-result-link]`
        )
        ?.focus();
    });
  }

  /** Sends a form of the panel with `fetch`; the list changes only on success. */
  async function send(
    form: HTMLFormElement,
    submitter: HTMLButtonElement | null
  ) {
    const panel = form.closest<HTMLElement>("[data-result-panel]");
    const matchId = panel?.dataset.matchId ?? "";
    const body = new URLSearchParams();
    for (const [name, value] of new FormData(form))
      if (typeof value === "string") body.append(name, value);
    if (submitter?.name) body.set(submitter.name, submitter.value);

    const controls = [
      ...form.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
        "input, button, textarea"
      ),
    ];
    const wasDisabled = controls.map(control => control.disabled);
    controls.forEach(control => (control.disabled = true));
    const label = submitter?.textContent ?? "";
    const busy = submitter?.dataset.busyLabel ?? DIALOG_MESSAGES.saving;
    if (submitter) submitter.textContent = busy;
    say(busy);
    const message = slot.querySelector<HTMLElement>("[data-result-message]");
    if (message) message.hidden = true;

    const restore = (text: string) => {
      controls.forEach((control, index) => {
        control.disabled = wasDisabled[index];
      });
      if (submitter) submitter.textContent = label;
      say("");
      const target = message ?? status;
      target.textContent = text;
      target.hidden = false;
      target.scrollIntoView?.({ block: "nearest" });
    };

    let html: string;
    try {
      const response = await fetch(form.action, {
        method: "POST",
        body,
        credentials: "same-origin",
        headers: { [FRAGMENT_HEADER]: FRAGMENT_VALUE },
      });
      html = await response.text();
    } catch {
      restore(DIALOG_MESSAGES.saveFailed);
      return;
    }
    const answer = parse(html);
    const saved = answer.querySelector<HTMLElement>("[data-result-saved]");
    if (saved) {
      applySaved(saved, matchId);
      return;
    }
    const again = answer.querySelector("[data-result-panel]");
    if (again) {
      show(again);
      return;
    }
    restore(DIALOG_MESSAGES.saveFailed);
  }

  /** Wires the panel now in the dialog. */
  function wire() {
    const form = slot.querySelector<HTMLFormElement>("form[data-result-form]");
    if (form?.dataset.bestOf) {
      enhanceResultForm(form, { onSubmit: (f, s) => void send(f, s) });
    } else if (form) {
      form.addEventListener("submit", event => {
        event.preventDefault();
        const submitter = (event as SubmitEvent).submitter;
        void send(
          form,
          submitter instanceof HTMLButtonElement ? submitter : null
        );
      });
    }
    for (const cancel of slot.querySelectorAll("[data-result-cancel]"))
      cancel.addEventListener("click", event => {
        event.preventDefault();
        requestClose(dialog!);
      });
    for (const reload of slot.querySelectorAll<HTMLAnchorElement>(
      "[data-result-reload]"
    ))
      reload.addEventListener("click", event => {
        event.preventDefault();
        void load(reload.href);
      });
    // The error summary's links point at a set: focus it, without a hash
    // navigation that would add history under the dialog.
    for (const link of slot.querySelectorAll<HTMLAnchorElement>(
      '#error-summary a[href^="#"]'
    ))
      link.addEventListener("click", event => {
        event.preventDefault();
        const target = slot.querySelector(link.getAttribute("href")!);
        (
          target?.querySelector<HTMLElement>("input, textarea") ??
          (target as HTMLElement | null)
        )?.focus();
      });
  }

  list.addEventListener("click", event => {
    const link = (event.target as Element).closest<HTMLAnchorElement>(
      "a[data-result-link]"
    );
    if (
      !link ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    open(link.href);
  });
  dialog
    .querySelector("[data-result-close]")
    ?.addEventListener("click", () => requestClose(dialog));
  // Escape closes through history too, so Back is not needed afterwards.
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    requestClose(dialog);
  });
  dialog.addEventListener("close", () => {
    window.visualViewport?.removeEventListener("resize", fit);
    dialog.style.maxHeight = "";
  });
  // The active input stays in view as the keyboard opens and closes.
  dialog.addEventListener("focusin", event => {
    if (event.target instanceof HTMLInputElement)
      event.target.scrollIntoView({ block: "nearest" });
  });
}
