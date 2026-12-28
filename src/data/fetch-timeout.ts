/** How long a public data request may take before it counts as failed. */
export const FETCH_TIMEOUT_MS = 15_000;

/** A request that took longer than its time limit. */
export class FetchTimeoutError extends Error {
  override name = "FetchTimeoutError";
}

/**
 * Runs `work` (a fetch and the read of its body) with a time limit: past
 * `ms` the request is aborted and this rejects with `FetchTimeoutError`, even
 * when `work` ignores the signal. A stalled request on a bad mobile signal
 * then fails like any other, instead of hanging forever. An `AbortController`
 * with a timer is used rather than `AbortSignal.timeout`, so it works in every
 * browser and the timer is cleared as soon as the request settles.
 */
export async function withTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms = FETCH_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new FetchTimeoutError(`No answer in ${ms} ms`));
    }, ms);
  });
  try {
    return await Promise.race([work(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
