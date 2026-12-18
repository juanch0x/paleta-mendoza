// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startLivePolling } from "./live-polling";

// The in-flight guard on its own: with an interval shorter than a refresh
// (the island's 15-second fetch time limit keeps this from happening at 120
// seconds), a tick skips while the previous refresh is pending.
describe("startLivePolling", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips a tick while the previous refresh is still pending", async () => {
    let finish: () => void = () => {};
    const refresh = vi.fn(
      () => new Promise<void>(resolve => (finish = resolve))
    );
    const stop = startLivePolling(refresh, { intervalMs: 1_000 });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(refresh).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    stop();
  });

  it("goes on after a refresh that rejects", async () => {
    const refresh = vi.fn(() => Promise.reject(new Error("offline")));
    const stop = startLivePolling(refresh, { intervalMs: 1_000 });

    await vi.advanceTimersByTimeAsync(3_000);

    expect(refresh).toHaveBeenCalledTimes(3);
    stop();
  });
});
