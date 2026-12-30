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
//   leaving the list: opening it pushes a history entry, and `onPopState`
//   closes the dialog. Astro's router must not render the list again for it
//   (that would lose the notice and the focus), so `onPopState` runs before
//   the router's own listener, called by the one Layout.astro adds first.
//   It stops the event only when the entry is the list already on screen.
// - Saving: the browser checks first (result-form.ts, the same pure rules
//   as the server), then the form is sent with `fetch` while the dialog
//   says "Guardando…" with its inputs disabled. Nothing changes in the list
//   before the server answers (no optimistic update). The answer is the
//   saved card, the missing result marks of every match (a result can mark
//   or unmark others), the day chips and the "Falta resultado" toggle, all
//   rendered by the server (ResultSaved.astro); they replace their twins in
//   the list, the dialog closes, the notice shows at the top, and the next
//   match to load gets the focus.
// - A refusal (a conflict, a check the server repeats) keeps the dialog
//   open with the server's panel. A failure keeps it open with what was
//   typed and a message that says why (signed out, refused, our problem,
//   the connection, or a wait that ran out) and what to do.
// - Every request has a time limit, and an answer that arrives after the
//   dialog closed or moved to another match is not shown (a save's answer
//   still updates the list, since the save landed).

/** The key of the dialog's history entry in `history.state`. */
const ENTRY_KEY = "resultDialog";

/** How long a load and a save may take before the dialog gives up. */
export const TIME_LIMITS = { load: 10_000, save: 15_000 } as const;

/** The sign-in page and its return parameter (src/server/auth/paths.ts). */
export const SIGN_IN = { path: "/ingresar", returnParam: "volver" } as const;

export const DIALOG_MESSAGES = {
  loading: "Cargando…",
  saving: "Guardando…",
  openFailed:
    "No pudimos abrir el partido. Revisá tu conexión y volvé a intentar.",
  saveFailed:
    "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar «Guardar».",
  saveTimedOut:
    "No sabemos si se guardó: la conexión tardó demasiado. Tocá «Guardar» de nuevo; si ya se había guardado, te lo vamos a mostrar.",
  saveBroke:
    "No pudimos guardar por un problema nuestro, probá de nuevo. Lo que escribiste sigue en el formulario.",
  clearFailed:
    "No pudimos borrar el resultado. Revisá tu conexión y volvé a intentar.",
  clearTimedOut:
    "No sabemos si se borró: la conexión tardó demasiado. Probá de nuevo; si ya se había borrado, te lo vamos a mostrar.",
  clearBroke:
    "No pudimos borrar el resultado por un problema nuestro, probá de nuevo.",
  signedOut: "Tu sesión terminó. Ingresá de nuevo.",
  forbidden: "No tenés permiso para cargar resultados en este torneo.",
  refused:
    "Este partido ya no acepta cambios (el torneo cambió). Volvé a abrir la lista de partidos.",
} as const;

export const DIALOG_LINKS = {
  open: "Abrir el partido",
  signIn: "Ingresar",
} as const;

declare global {
  interface Window {
    /** Called on `popstate` before Astro's router (Layout.astro). */
    beforeRouterPopState?: (event: PopStateEvent) => void;
  }
}

/** A page's address without its hash. */
const pageOf = ({ pathname, search }: Location | URL) => pathname + search;

/** Loading the list again; replaced in tests (jsdom cannot navigate). */
export const dialogEnvironment = {
  /**
   * In place of the list's entry, so Back does not find it twice. An
   * address that differs only in its hash would not load: that one reloads.
   */
  navigate: (url: string) => {
    const same =
      pageOf(new URL(url, window.location.href)) === pageOf(window.location);
    if (!same) return window.location.replace(url);
    history.replaceState(history.state, "", url);
    window.location.reload();
  },
};

/** The token of the history entry the open dialog pushed, if any. */
let openEntry: string | undefined;
/** The list on screen, by its address; none while the router leaves it. */
let onScreen: string | undefined;
let listening = false;
/** A `history.back()` is on its way (a second close must not go back twice). */
let closing = false;
/**
 * Which opening of the dialog is current: every open and close moves it on,
 * so an answer to an earlier one is recognized and not shown.
 */
let session = 0;

const dialogOf = () =>
  document.querySelector<HTMLDialogElement>("[data-result-dialog]");

/** What to do once the dialog has closed (focus the next match). */
let afterClose: (() => void) | undefined;

function closeNow(dialog: HTMLDialogElement) {
  closing = false;
  session++;
  if (dialog.open) dialog.close();
  const then = afterClose;
  afterClose = undefined;
  then?.();
}

/**
 * Closes the dialog. While it has its history entry, going back pops it
 * (the `popstate` listener closes the dialog), so Back and "Cancelar" leave
 * history as it was before the dialog opened. A second request before the
 * first one's `popstate` arrives does not go back again (it would leave the
 * list).
 */
function requestClose(dialog: HTMLDialogElement, then?: () => void) {
  if (closing) {
    afterClose = then ?? afterClose;
    return;
  }
  afterClose = then;
  if (openEntry !== undefined) {
    closing = true;
    history.back();
  } else closeNow(dialog);
}

/**
 * Runs before Astro's router. Landing on an entry of the list already on
 * screen (Back from the dialog, or Forward to its entry once closed) is not
 * a navigation, so the router does not hear of it. Any other entry is the
 * router's to render, even one the dialog left behind. Either way, leaving
 * the dialog's entry closes the dialog.
 */
function onPopState(event: PopStateEvent) {
  const dialog = dialogOf();
  if (!dialog) return;
  if (onScreen === pageOf(window.location)) event.stopImmediatePropagation();
  const token = (history.state as Record<string, unknown> | null)?.[ENTRY_KEY];
  if (openEntry === undefined || token === openEntry) return;
  openEntry = undefined;
  closeNow(dialog);
}

const parse = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");

/** Why a request did not bring back a usable page. */
type Failure =
  | { kind: "network" }
  | { kind: "timeout" }
  | { kind: "signed-out"; signIn: string }
  | { kind: "refused"; message: string }
  | { kind: "broken" };

type Answer = { ok: true; page: Document } | { ok: false; failure: Failure };

/** `fetch` with a time limit; never throws. */
async function request(
  url: string,
  init: RequestInit,
  limit: number
): Promise<Answer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limit);
  try {
    const response = await fetch(url, {
      ...init,
      credentials: "same-origin",
      signal: controller.signal,
    });
    const signedOut =
      response.status === 401 ||
      (response.redirected &&
        new URL(response.url, window.location.href).pathname === SIGN_IN.path);
    if (signedOut)
      return {
        ok: false,
        failure: { kind: "signed-out", signIn: signInHref() },
      };
    const page = parse(await response.text());
    // A result screen (a form with a refusal or a conflict comes back with
    // 409, 422 or 503) or the saved card: the caller shows it.
    if (page.querySelector("[data-result-panel], [data-result-saved]"))
      return { ok: true, page };
    if ([403, 409, 503].includes(response.status)) {
      const own = page
        .querySelector("[data-refusal-message]")
        ?.textContent?.trim();
      return {
        ok: false,
        failure: {
          kind: "refused",
          message:
            own ||
            (response.status === 403
              ? DIALOG_MESSAGES.forbidden
              : response.status === 409
                ? DIALOG_MESSAGES.refused
                : DIALOG_MESSAGES.saveBroke),
        },
      };
    }
    return { ok: false, failure: { kind: "broken" } };
  } catch (error) {
    return {
      ok: false,
      failure: {
        kind:
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
            ? "timeout"
            : "network",
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

/** The sign-in page, back to the list as it is now. */
const signInHref = () =>
  `${SIGN_IN.path}?${SIGN_IN.returnParam}=${encodeURIComponent(
    window.location.pathname + window.location.search
  )}`;

const LINK_CLASS =
  "text-accent mt-3 inline-flex min-h-11 items-center text-lg font-semibold underline underline-offset-4";

function linkTo(href: string, text: string) {
  const link = document.createElement("a");
  link.href = href;
  link.textContent = text;
  link.className = LINK_CLASS;
  return link;
}

/** Sets up the dialog of the matches page; run on every `astro:page-load`. */
export function setUpResultDialog() {
  openEntry = undefined;
  afterClose = undefined;
  closing = false;
  onScreen = undefined;
  session++;
  const dialog = dialogOf();
  const list = document.querySelector<HTMLElement>("[data-match-list]");
  if (!dialog || !list || typeof dialog.showModal !== "function") return;
  if (!listening) {
    window.beforeRouterPopState = onPopState;
    document.addEventListener("astro:before-preparation", () => {
      onScreen = undefined;
    });
    listening = true;
  }
  onScreen = pageOf(window.location);
  const slot = dialog.querySelector<HTMLElement>("[data-result-slot]")!;
  const status = dialog.querySelector<HTMLElement>("[data-result-status]")!;
  const say = (text: string) => {
    status.textContent = text;
    status.hidden = text === "";
  };
  /** The latest load or save: an older one's answer is not shown. */
  let latest = 0;
  const ticket = () => {
    const mine = { session, request: ++latest };
    return () =>
      mine.session === session && mine.request === latest && dialog.open;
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
      "fieldset:not([disabled]) input[data-games]"
    );
    (alert ?? invalid ?? first)?.focus();
  }

  /** Loads the result screen `href` into the dialog. */
  async function load(href: string) {
    const current = ticket();
    slot.replaceChildren();
    say(DIALOG_MESSAGES.loading);
    const answer = await request(href, {}, TIME_LIMITS.load);
    if (!current()) return;
    const panel = answer.ok
      ? answer.page.querySelector("[data-result-panel]")
      : null;
    if (panel) {
      show(panel);
      return;
    }
    // Not a result screen (refused, signed out, offline, too slow): say so,
    // and offer the screen itself (or the sign-in).
    if (!answer.ok && answer.failure.kind === "signed-out") {
      say(DIALOG_MESSAGES.signedOut);
      slot.replaceChildren(linkTo(answer.failure.signIn, DIALOG_LINKS.signIn));
      return;
    }
    say(
      !answer.ok && answer.failure.kind === "refused"
        ? answer.failure.message
        : DIALOG_MESSAGES.openFailed
    );
    slot.replaceChildren(linkTo(href, DIALOG_LINKS.open));
  }

  function open(href: string) {
    if (!dialog!.open) {
      session++;
      closing = false;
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

  /** The list's empty state, when the last card has left it. */
  function showEmptyList() {
    const empty = document.querySelector<HTMLTemplateElement>(
      "template[data-empty-list]"
    );
    if (empty) list!.replaceChildren(empty.content.cloneNode(true));
  }

  /**
   * Whether the list on screen is too old to take the answer in place:
   * someone else changed other matches, or the default day turned over, so
   * it lacks a listed card, shows another card with a result it no longer
   * has (or without the one it has), or is on another day.
   */
  function isOutdated(saved: HTMLElement, matchId: string) {
    const idsOf = (ids: string | undefined) =>
      (ids ?? "").split(" ").filter(Boolean);
    const played = new Set(idsOf(saved.dataset.played));
    /** The selected day's link; none under "Todos". */
    const dayIn = (strip: Element | null) =>
      strip?.querySelector("[aria-current]")?.getAttribute("href");
    return (
      dayIn(document.querySelector("[data-day-strip]")) !==
        dayIn(saved.querySelector("[data-saved-days]")) ||
      idsOf(saved.dataset.listed).some(id => {
        const row = list!.querySelector<HTMLElement>(
          `[data-match-id="${CSS.escape(id)}"]`
        );
        return (
          !row || (id !== matchId && played.has(id) !== "played" in row.dataset)
        );
      })
    );
  }

  /** Takes a card out of the list, with its day when it was the last one. */
  function removeCard(row: Element) {
    const group = row.closest("section");
    row.remove();
    if (group && !group.querySelector("[data-match-row]")) group.remove();
  }

  /** A copy of what the server drew in `source`, for the list. */
  const copyOf = (source: Element) =>
    [...source.childNodes].map(node => document.importNode(node, true));

  /**
   * Swaps the server's saved card, marks, day chips, toggle and notice into
   * the list. The server says which matches are listed and which are marked;
   * nothing is decided here.
   */
  function applyToList(saved: HTMLElement, card: Element, matchId: string) {
    const listed = new Set((saved.dataset.listed ?? "").split(" "));
    for (const row of list!.querySelectorAll<HTMLElement>("[data-match-row]")) {
      const id = row.dataset.matchId ?? "";
      if (!listed.has(id)) {
        removeCard(row);
        continue;
      }
      if (id === matchId) {
        row.replaceWith(document.importNode(card, true));
        continue;
      }
      const mark = saved.querySelector(
        `[data-saved-marks] [data-missing-result="${CSS.escape(id)}"]`
      );
      row
        .querySelector("[data-mark-slot]")
        ?.replaceChildren(...(mark ? [document.importNode(mark, true)] : []));
    }
    if (!list!.querySelector("[data-match-row]")) showEmptyList();
    const days = saved.querySelector("[data-saved-days]");
    if (days)
      document
        .querySelector("[data-day-strip]")
        ?.replaceChildren(...copyOf(days));
    const toggleSlot = saved.querySelector("[data-missing-slot]");
    const pageSlot = document.querySelector(
      "[data-match-filters] [data-missing-slot]"
    );
    if (toggleSlot && pageSlot) pageSlot.replaceChildren(...copyOf(toggleSlot));
    const notice = saved.querySelector("[data-saved-notice] > *");
    if (notice)
      document
        .querySelector("[data-result-notices]")
        ?.replaceChildren(document.importNode(notice, true));
  }

  /** After the list took the answer: close, and move on to the next match. */
  function closeAfterSaved(saved: HTMLElement, matchId: string) {
    const next = saved.dataset.next;
    requestClose(dialog!, () => {
      const linkOf = (id: string) =>
        list!.querySelector<HTMLElement>(
          `[data-match-id="${CSS.escape(id)}"] [data-result-link]`
        );
      const target = next ? linkOf(next) : null;
      if (target) {
        target.scrollIntoView({ block: "center" });
        target.focus({ preventScroll: true });
        return;
      }
      const shown = document.querySelector<HTMLElement>(
        "[data-result-notices] > *"
      );
      if (shown) {
        shown.scrollIntoView({ block: "start" });
        shown.focus({ preventScroll: true });
        return;
      }
      linkOf(matchId)?.focus();
    });
  }

  /** The message for a failed save or clear, by cause. */
  function failureText(failure: Failure, clearing: boolean): string {
    switch (failure.kind) {
      case "timeout":
        return clearing
          ? DIALOG_MESSAGES.clearTimedOut
          : DIALOG_MESSAGES.saveTimedOut;
      case "network":
        return clearing
          ? DIALOG_MESSAGES.clearFailed
          : DIALOG_MESSAGES.saveFailed;
      case "signed-out":
        return DIALOG_MESSAGES.signedOut;
      case "refused":
        return failure.message;
      case "broken":
        return clearing
          ? DIALOG_MESSAGES.clearBroke
          : DIALOG_MESSAGES.saveBroke;
    }
  }

  /** Sends a form of the panel with `fetch`; the list changes only on success. */
  async function send(
    form: HTMLFormElement,
    submitter: HTMLButtonElement | null
  ) {
    const current = ticket();
    const panel = form.closest<HTMLElement>("[data-result-panel]");
    const matchId = panel?.dataset.matchId ?? "";
    const clearing = submitter?.value.startsWith("borrar") ?? false;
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

    /** Gives the form back as it was, with what was typed, and says why. */
    const restore = (text: string, link?: HTMLAnchorElement) => {
      controls.forEach((control, index) => {
        control.disabled = wasDisabled[index];
      });
      if (submitter) submitter.textContent = label;
      say("");
      const target = message ?? status;
      target.textContent = text;
      if (link) {
        target.appendChild(document.createTextNode(" "));
        target.appendChild(link);
      }
      target.hidden = false;
      target.scrollIntoView?.({ block: "nearest" });
    };

    try {
      const answer = await request(
        form.action,
        {
          method: "POST",
          body,
          headers: { [FRAGMENT_HEADER]: FRAGMENT_VALUE },
        },
        TIME_LIMITS.save
      );
      const saved = answer.ok
        ? answer.page.querySelector<HTMLElement>("[data-result-saved]")
        : null;
      if (saved) {
        // The user went to another page while this was being saved: there is
        // no list to update, and loading it would take them off that page
        // and lose what they are typing.
        if (!list!.isConnected) return;
        const card = saved.querySelector("[data-saved-card] > li");
        const reload = () =>
          requestClose(dialog!, () =>
            dialogEnvironment.navigate(
              saved.dataset.list ?? window.location.href
            )
          );
        // Cut short (no end marker), or the matches could not be read
        // again: the list is loaded again, even when the dialog moved on,
        // so it never keeps the card from before a save that landed.
        if (!card || !saved.querySelector("[data-fragment-end]")) {
          reload();
          return;
        }
        // Too old to patch: loaded again too, unless another match is open
        // by now (what is being typed there matters more).
        if ((current() || !dialog!.open) && isOutdated(saved, matchId)) {
          reload();
          return;
        }
        // The save landed: the list takes it even when the dialog moved on.
        applyToList(saved, card, matchId);
        if (current()) closeAfterSaved(saved, matchId);
        return;
      }
      if (!current()) return;
      const again = answer.ok
        ? answer.page.querySelector("[data-result-panel]")
        : null;
      if (again) {
        show(again);
        return;
      }
      if (!answer.ok && answer.failure.kind === "signed-out") {
        restore(
          DIALOG_MESSAGES.signedOut,
          linkTo(answer.failure.signIn, DIALOG_LINKS.signIn)
        );
        return;
      }
      restore(
        failureText(answer.ok ? { kind: "broken" } : answer.failure, clearing)
      );
    } catch {
      // Anything unexpected after the form was disabled: give it back.
      if (current())
        restore(
          clearing ? DIALOG_MESSAGES.clearBroke : DIALOG_MESSAGES.saveBroke
        );
    }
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
