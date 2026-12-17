/** How often the page of the tournament in progress refreshes (issue 28). */
export const LIVE_POLL_INTERVAL_MS = 120_000;

/**
 * Calls `refresh` every `intervalMs` while the page is visible. A hidden tab
 * makes no request; when it becomes visible again it refreshes at once if
 * the last refresh is older than `intervalMs`, and otherwise waits out the
 * rest of the interval. The first refresh comes one interval after the
 * start, since the caller has just loaded the data. Returns the stop
 * function.
 */
export function startLivePolling(
  refresh: () => void,
  {
    intervalMs = LIVE_POLL_INTERVAL_MS,
    doc = document,
    now = () => Date.now(),
  }: { intervalMs?: number; doc?: Document; now?: () => number } = {}
): () => void {
  let last = now();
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
    if (doc.hidden) return cancel();
    last = now();
    refresh();
    schedule(intervalMs);
  }
  const onVisibilityChange = () => {
    if (doc.hidden) return cancel();
    const elapsed = now() - last;
    if (elapsed >= intervalMs) tick();
    else schedule(intervalMs - elapsed);
  };

  if (!doc.hidden) schedule(intervalMs);
  doc.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    cancel();
    doc.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
