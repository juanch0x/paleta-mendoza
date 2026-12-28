// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LIVE_POLL_INTERVAL_MS,
  LIVE_POLL_JITTER_MS,
  LIVE_POLL_MAX_BACKOFF_MS,
  REFRESH_FAILED,
} from "./live-polling";
import { startLivePolling } from "./live-polling";

// The poller on its own, with fake timers and an injected random: the
// in-flight guard, the backoff after failures and the jitter. The island's
// tests cover the visibility pause, the idle stop and the stop on a 404.
describe("startLivePolling", () => {
  /** No jitter: 0.5 shifts each wait by 0. */
  const still = () => 0.5;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The times (ms since start) at which `refresh` was called. */
  function recorder(outcomes: (() => Promise<unknown>)[]) {
    const start = Date.now();
    const at: number[] = [];
    const refresh = vi.fn(() => {
      at.push(Date.now() - start);
      return outcomes[Math.min(at.length - 1, outcomes.length - 1)]();
    });
    return { refresh, at };
  }
  const works = () => Promise.resolve("ready");
  const fails = () => Promise.resolve(REFRESH_FAILED);
  const rejects = () => Promise.reject(new Error("offline"));

  it("skips a tick while the previous refresh is still pending", async () => {
    let finish: () => void = () => {};
    const refresh = vi.fn(
      () => new Promise<void>(resolve => (finish = resolve))
    );
    const stop = startLivePolling(refresh, {
      intervalMs: 1_000,
      random: still,
    });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(refresh).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    stop();
  });

  it("goes on after a refresh that rejects, backing off", async () => {
    const { refresh, at } = recorder([rejects]);
    const stop = startLivePolling(refresh, { random: still, idleMs: Infinity });

    await vi.advanceTimersByTimeAsync(25 * 60_000);

    expect(at.slice(0, 4)).toEqual([120_000, 360_000, 840_000, 1_320_000]);
    stop();
  });

  it("doubles the wait after each failure, up to 480 seconds", async () => {
    const { refresh, at } = recorder([fails]);
    const stop = startLivePolling(refresh, { random: still, idleMs: Infinity });

    await vi.advanceTimersByTimeAsync(30 * 60_000);

    const waits = at.map((time, index) => time - (at[index - 1] ?? 0));
    expect(waits.slice(0, 5)).toEqual([
      LIVE_POLL_INTERVAL_MS,
      240_000,
      LIVE_POLL_MAX_BACKOFF_MS,
      LIVE_POLL_MAX_BACKOFF_MS,
      LIVE_POLL_MAX_BACKOFF_MS,
    ]);
    stop();
  });

  it("goes back to 120 seconds after a refresh that works", async () => {
    const { refresh, at } = recorder([works, fails, fails, works, works]);
    const stop = startLivePolling(refresh, { random: still, idleMs: Infinity });

    await vi.advanceTimersByTimeAsync(25 * 60_000);

    const waits = at.map((time, index) => time - (at[index - 1] ?? 0));
    expect(waits.slice(0, 6)).toEqual([
      120_000, 120_000, 240_000, 480_000, 120_000, 120_000,
    ]);
    stop();
  });

  it("shifts each wait by up to 10 seconds either way", async () => {
    const draws = [0, 0.999_999, 0.25];
    let draw = 0;
    const random = () => draws[draw++ % draws.length];
    const { refresh, at } = recorder([works]);
    const stop = startLivePolling(refresh, { random, idleMs: Infinity });

    await vi.advanceTimersByTimeAsync(10 * 60_000);

    const waits = at.map((time, index) => time - (at[index - 1] ?? 0));
    expect(waits.slice(0, 3)).toEqual([
      LIVE_POLL_INTERVAL_MS - LIVE_POLL_JITTER_MS,
      LIVE_POLL_INTERVAL_MS + LIVE_POLL_JITTER_MS,
      LIVE_POLL_INTERVAL_MS - LIVE_POLL_JITTER_MS / 2,
    ]);
    stop();
  });

  it("schedules nothing once stopped, even when a refresh settles later", async () => {
    let finish: () => void = () => {};
    const refresh = vi.fn(
      () => new Promise<void>(resolve => (finish = resolve))
    );
    const stop = startLivePolling(refresh, { random: still, idleMs: Infinity });

    await vi.advanceTimersByTimeAsync(LIVE_POLL_INTERVAL_MS);
    stop();
    finish();
    await vi.advanceTimersByTimeAsync(10 * LIVE_POLL_INTERVAL_MS);

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
