// Reads the panel's home again when its user comes back to it after a while:
// a phone keeps the tab as it was, so the home could offer a match someone
// else loaded meanwhile. Only the home (`data-panel-home`), which has no form
// to lose. The new content takes the place of the old one in the page, with
// no reload: the scroll stays, a phone that wakes up without signal keeps
// what it had, and a tap always wins over it.

/** How long the page must have been out of sight. */
export const AWAY_MS = 5 * 60 * 1000;
/** How long an answer may take: later, it would change what is being read. */
export const TIMEOUT_MS = 10 * 1000;
/** After a failed read, while the home is on screen. */
export const RETRY_MS = 15 * 1000;
export const MAX_RETRIES = 4;

const homeIn = (root: Document) =>
  root.querySelector<HTMLElement>("[data-panel-home]");

/** Puts `next` in the page, with the focus on the link that had it. */
function replaceHome(current: HTMLElement, next: HTMLElement) {
  const focused = document.activeElement;
  const href = current.contains(focused) && focused?.getAttribute("href");
  current.replaceWith(next);
  if (!href) return;
  [...next.querySelectorAll("a")]
    .find(link => link.getAttribute("href") === href)
    ?.focus({ preventScroll: true });
}

/**
 * Call it once: Astro runs a page's module once for the whole visit, so the
 * listeners stay across navigations and act only while the home is on
 * screen. `reload` is for an answer that is not the home: the session ended.
 * Returns what takes the listeners off, for the tests.
 */
export function refreshHomeOnReturn(
  reload: () => void = () => location.reload()
): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  let hiddenAt: number | undefined;
  let stale = false;
  let retries = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let reading: AbortController | undefined;

  const stopReading = () => {
    clearTimeout(retry);
    reading?.abort();
    reading = undefined;
  };

  const refresh = async () => {
    if (!stale || document.hidden || !homeIn(document)) return;
    stopReading();
    if (!navigator.onLine) return;
    const attempt = new AbortController();
    reading = attempt;
    const timeout = setTimeout(() => attempt.abort(), TIMEOUT_MS);
    let html: string | undefined;
    try {
      const answer = await fetch(location.href, {
        cache: "no-store",
        signal: attempt.signal,
      });
      if (answer.ok) html = await answer.text();
    } catch {
      // No signal, or too slow: tried again below.
    }
    clearTimeout(timeout);
    // A tap, another read or leaving the page took over.
    if (reading !== attempt) return;
    reading = undefined;
    if (html === undefined) {
      if (retries++ < MAX_RETRIES)
        retry = setTimeout(() => void refresh(), RETRY_MS);
      return;
    }
    const current = homeIn(document);
    if (!current) return;
    stale = false;
    const next = homeIn(new DOMParser().parseFromString(html, "text/html"));
    if (next) replaceHome(current, document.importNode(next, true));
    else reload();
  };
  const left = () => {
    hiddenAt ??= Date.now();
    stopReading();
  };
  const back = () => {
    if (hiddenAt !== undefined && Date.now() - hiddenAt >= AWAY_MS)
      stale = homeIn(document) !== null;
    hiddenAt = undefined;
    retries = 0;
    void refresh();
  };
  // Another page comes from the server: nothing old is left on screen.
  const fresh = () => {
    stale = false;
    stopReading();
  };

  document.addEventListener(
    "visibilitychange",
    () => (document.hidden ? left() : back()),
    { signal }
  );
  // A page the browser kept whole, and brings back with its Back button.
  window.addEventListener("pagehide", left, { signal });
  window.addEventListener("pageshow", back, { signal });
  window.addEventListener("online", () => void refresh(), { signal });
  document.addEventListener("astro:before-preparation", fresh, { signal });
  return () => {
    listeners.abort();
    stopReading();
  };
}
