/** How often the page of the tournament in progress refreshes (issue 28). */
export const LIVE_POLL_INTERVAL_MS = 120_000;

/**
 * How long a visible page polls with no interaction before it stops, so a
 * tab or a TV left open does not read all day (issue 28 review).
 */
export const LIVE_POLL_IDLE_MS = 30 * 60_000;

/**
 * The longest wait after failed refreshes: each failure (a 5xx, a timeout,
 * no network) doubles the wait, up to this, so a struggling D1 gets fewer
 * requests; a refresh that works goes back to `intervalMs`.
 */
export const LIVE_POLL_MAX_BACKOFF_MS = 480_000;

/**
 * A random shift of up to this, either way, on each wait, so the phones that
 * opened the page together do not poll in step.
 */
export const LIVE_POLL_JITTER_MS = 10_000;

/** What `refresh` resolves to when it failed and is worth backing off. */
export const REFRESH_FAILED = "failed";

/** What counts as someone using the page. */
const INTERACTIONS = ["pointerdown", "keydown", "scroll", "touchstart"];

type Options = {
  intervalMs?: number;
  idleMs?: number;
  maxBackoffMs?: number;
  jitterMs?: number;
  /** A number in [0, 1), as `Math.random`; injected by tests. */
  random?: () => number;
  doc?: Document;
  now?: () => number;
};

/**
 * Calls `refresh` every `intervalMs` while the page is visible and in use.
 *
 * - The first refresh comes one interval after the start, since the caller
 *   has just loaded the data.
 * - The next refresh is scheduled when the previous one settles, so a slow
 *   connection never stacks requests (the in-flight guard).
 * - A refresh that rejects or resolves to `REFRESH_FAILED` doubles the next
 *   wait, up to `maxBackoffMs`; one that works resets it to `intervalMs`.
 * - Every wait is shifted by a random amount of up to `jitterMs` either way.
 * - A hidden tab makes no request. When it becomes visible again it
 *   refreshes at once if the last refresh is older than the current wait,
 *   and otherwise waits out the rest.
 * - After `idleMs` with no interaction it stops; an interaction or a
 *   visibility return resumes it the same way.
 *
 * Returns the stop function. Stopping a 404 is the caller's: it calls the
 * stop function once the tournament is gone.
 */
export function startLivePolling(
  refresh: () => Promise<unknown>,
  {
    intervalMs = LIVE_POLL_INTERVAL_MS,
    idleMs = LIVE_POLL_IDLE_MS,
    maxBackoffMs = LIVE_POLL_MAX_BACKOFF_MS,
    jitterMs = LIVE_POLL_JITTER_MS,
    random = Math.random,
    doc = document,
    now = () => Date.now(),
  }: Options = {}
): () => void {
  let last = now();
  let lastActivity = now();
  let pending = false;
  let stopped = false;
  let wait = intervalMs;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const jittered = (ms: number) =>
    Math.max(0, Math.round(ms + (random() * 2 - 1) * jitterMs));
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (delay: number) => {
    cancel();
    timer = setTimeout(tick, delay);
  };
  function settled(failed: boolean) {
    pending = false;
    wait = failed ? Math.min(wait * 2, maxBackoffMs) : intervalMs;
    if (!stopped && !doc.hidden) schedule(jittered(wait));
  }
  function tick() {
    cancel();
    if (stopped || doc.hidden || pending) return;
    if (now() - lastActivity >= idleMs) return; // idle: wait for activity
    last = now();
    pending = true;
    refresh().then(
      outcome => settled(outcome === REFRESH_FAILED),
      () => settled(true)
    );
  }
  /** Fetches at once when the data is stale, else waits out the rest. */
  const resume = () => {
    if (pending) return; // the refresh in flight schedules the next one
    const elapsed = now() - last;
    if (elapsed >= wait) tick();
    else schedule(wait - elapsed);
  };

  const onVisibilityChange = () => {
    if (doc.hidden) return cancel();
    lastActivity = now();
    resume();
  };
  const onActivity = () => {
    const wasIdle = timer === undefined && !pending && !doc.hidden;
    lastActivity = now();
    if (wasIdle) resume();
  };

  if (!doc.hidden) schedule(jittered(intervalMs));
  doc.addEventListener("visibilitychange", onVisibilityChange);
  for (const type of INTERACTIONS) {
    doc.addEventListener(type, onActivity, { capture: true, passive: true });
  }
  return () => {
    stopped = true;
    cancel();
    doc.removeEventListener("visibilitychange", onVisibilityChange);
    for (const type of INTERACTIONS) {
      doc.removeEventListener(type, onActivity, { capture: true });
    }
  };
}
