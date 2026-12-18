/** How often the page of the tournament in progress refreshes (issue 28). */
export const LIVE_POLL_INTERVAL_MS = 120_000;

/**
 * How long a visible page polls with no interaction before it stops, so a
 * tab or a TV left open does not read all day (issue 28 review).
 */
export const LIVE_POLL_IDLE_MS = 30 * 60_000;

/** What counts as someone using the page. */
const INTERACTIONS = ["pointerdown", "keydown", "scroll", "touchstart"];

type Options = {
  intervalMs?: number;
  idleMs?: number;
  doc?: Document;
  now?: () => number;
};

/**
 * Calls `refresh` every `intervalMs` while the page is visible and in use.
 *
 * - The first refresh comes one interval after the start, since the caller
 *   has just loaded the data.
 * - A hidden tab makes no request. When it becomes visible again it
 *   refreshes at once if the last refresh is older than `intervalMs`, and
 *   otherwise waits out the rest of the interval.
 * - A tick skips while the previous refresh is still pending, so a slow
 *   connection never stacks requests.
 * - After `idleMs` with no interaction it stops; an interaction or a
 *   visibility return resumes it the same way.
 *
 * Returns the stop function.
 */
export function startLivePolling(
  refresh: () => Promise<unknown>,
  {
    intervalMs = LIVE_POLL_INTERVAL_MS,
    idleMs = LIVE_POLL_IDLE_MS,
    doc = document,
    now = () => Date.now(),
  }: Options = {}
): () => void {
  let last = now();
  let lastActivity = now();
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (delay: number) => {
    cancel();
    timer = setTimeout(tick, delay);
  };
  function tick() {
    cancel();
    if (doc.hidden) return;
    if (now() - lastActivity >= idleMs) return; // idle: wait for activity
    schedule(intervalMs);
    if (pending) return;
    last = now();
    pending = true;
    void refresh()
      .catch(() => undefined)
      .finally(() => {
        pending = false;
      });
  }
  /** Fetches at once when the data is stale, else waits out the rest. */
  const resume = () => {
    const elapsed = now() - last;
    if (elapsed >= intervalMs) tick();
    else schedule(intervalMs - elapsed);
  };

  const onVisibilityChange = () => {
    if (doc.hidden) return cancel();
    lastActivity = now();
    resume();
  };
  const onActivity = () => {
    const wasIdle = timer === undefined && !doc.hidden;
    lastActivity = now();
    if (wasIdle) resume();
  };

  if (!doc.hidden) schedule(intervalMs);
  doc.addEventListener("visibilitychange", onVisibilityChange);
  for (const type of INTERACTIONS) {
    doc.addEventListener(type, onActivity, { capture: true, passive: true });
  }
  return () => {
    cancel();
    doc.removeEventListener("visibilitychange", onVisibilityChange);
    for (const type of INTERACTIONS) {
      doc.removeEventListener(type, onActivity, { capture: true });
    }
  };
}
