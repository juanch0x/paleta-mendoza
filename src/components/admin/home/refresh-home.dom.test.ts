// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AWAY_MS,
  MAX_RETRIES,
  refreshHomeOnReturn,
  RETRY_MS,
  TIMEOUT_MS,
} from "./refresh-home";

// The home is read again when its user comes back to it after a while.

const reload = vi.fn();
let server: ReturnType<typeof vi.fn>;
let stop: () => void;
let hidden = false;
let online = true;

const home = (text: string) =>
  `<div data-panel-home><a href="/other">Otro</a><a href="/load">${text}</a></div>`;
const page = (body: string) => ({
  ok: true,
  text: async () => `<html><body><main>${body}</main></body></html>`,
});
const shown = () => document.querySelector("[href='/load']")?.textContent;

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  online = true;
  reload.mockClear();
  server = vi.fn(async () => page(home("new")));
  vi.stubGlobal("fetch", server);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  document.body.innerHTML = home("old");
  stop = refreshHomeOnReturn(reload);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
function show(visible: boolean) {
  hidden = !visible;
  document.dispatchEvent(new Event("visibilitychange"));
  return wait();
}
async function away(ms: number) {
  await show(false);
  await wait(ms);
  await show(true);
}
const noNetwork = () => Promise.reject(new TypeError("no network"));

describe("coming back to the home", () => {
  it("reads it again after five minutes, once, without a reload", async () => {
    await away(AWAY_MS);
    expect(shown()).toBe("new");

    await away(1000);
    window.dispatchEvent(new Event("online"));
    await wait(RETRY_MS);
    expect(server).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it("leaves it alone before that", async () => {
    await away(AWAY_MS - 1);

    expect(server).not.toHaveBeenCalled();
  });

  it("leaves other screens alone, which may hold a form", async () => {
    document.body.innerHTML = "<form></form>";
    await away(AWAY_MS);

    expect(server).not.toHaveBeenCalled();
  });

  it("keeps the focus on the same link", async () => {
    document.querySelector<HTMLElement>("[href='/load']")!.focus();
    await away(AWAY_MS);

    expect(shown()).toBe("new");
    expect(document.activeElement?.getAttribute("href")).toBe("/load");
  });

  it("waits for the connection", async () => {
    online = false;
    await away(AWAY_MS);
    expect(server).not.toHaveBeenCalled();

    online = true;
    window.dispatchEvent(new Event("online"));
    await wait();
    expect(shown()).toBe("new");
  });

  it.each([
    ["no answer", noNetwork],
    ["a server error", async () => ({ ...page(home("error")), ok: false })],
  ])("keeps the page on %s, and tries again by itself", async (_, answer) => {
    server.mockImplementationOnce(answer);
    await away(AWAY_MS);
    expect(shown()).toBe("old");

    await wait(RETRY_MS);
    expect(shown()).toBe("new");
  });

  it("stops trying after a few times, until the user comes back", async () => {
    server.mockImplementation(noNetwork);
    await away(AWAY_MS);
    await wait(RETRY_MS * (MAX_RETRIES + 5));
    expect(server).toHaveBeenCalledTimes(1 + MAX_RETRIES);

    server.mockImplementation(async () => page(home("new")));
    await away(1000);
    expect(shown()).toBe("new");
  });

  it("drops an answer that takes too long", async () => {
    server.mockImplementationOnce(
      (_: string, { signal }: RequestInit) =>
        new Promise((_, reject) =>
          signal!.addEventListener("abort", () => reject(new Error("aborted")))
        )
    );
    await away(AWAY_MS);
    await wait(TIMEOUT_MS);
    expect(shown()).toBe("old");

    await wait(RETRY_MS);
    expect(shown()).toBe("new");
  });

  it("never gets in the way of a tap made while it reads", async () => {
    let answer: (value: unknown) => void = () => {};
    server.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    await away(AWAY_MS);
    document.dispatchEvent(new Event("astro:before-preparation"));
    answer(page(home("new")));
    await wait(RETRY_MS);

    expect(shown()).toBe("old");
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("goes to the sign-in when the session ended", async () => {
    server.mockResolvedValueOnce(page("<h1>Ingresar</h1>"));
    await away(AWAY_MS);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reads again a page the browser kept whole for the Back button", async () => {
    window.dispatchEvent(new Event("pagehide"));
    await wait(AWAY_MS);
    window.dispatchEvent(new Event("pageshow"));
    await wait();

    expect(shown()).toBe("new");
  });

  it("does nothing on the first load, or once stopped", async () => {
    window.dispatchEvent(new Event("pageshow"));
    await wait();
    stop();
    await away(AWAY_MS);

    expect(server).not.toHaveBeenCalled();
  });
});
