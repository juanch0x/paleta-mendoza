// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import TournamentFromEndpoint from "./TournamentFromEndpoint";

// The island in the browser: it fetches the tournament and, while it is in
// progress, shows the delay and the notice the endpoint serves (issue 27)
// above the fixture.

const pareja = {
  id: "1",
  categoria: "Tercera",
  nombre: "Ana Díaz / Beto Paz",
};
const fixture = {
  parejas: [pareja],
  partidos: [
    {
      id: "1",
      categoria: "Tercera",
      fase: "final",
      sets: [],
      a: { tipo: "pareja", pareja },
      b: { tipo: "label", label: "A definir" },
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  // Tells React that `act` drives the updates.
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

/** Mounts the island with `body` as the endpoint's answer, and waits for it. */
async function mount(body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
  );
  await act(async () => {
    root.render(<TournamentFromEndpoint src="/api/torneos/t.json" />);
  });
  // Let the fetch and its JSON settle, then the state update render.
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  return container.textContent ?? "";
}

describe("TournamentFromEndpoint with the delay and notice", () => {
  it("shows the delay and the notice the endpoint serves", async () => {
    const text = await mount({
      ...fixture,
      status: {
        delayMinutes: 20,
        notice: "Cancha 2 sin luz",
        noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
      },
    });

    expect(text).toContain("Los partidos vienen con ~20 min de demora");
    expect(text).toContain("Actualizado 15:40");
    expect(text).toContain("Cancha 2 sin luz");
    expect(text).toContain("Ana Díaz / Beto Paz");
  });

  it("shows neither without a status (a finished tournament)", async () => {
    const text = await mount(fixture);

    expect(text).toContain("Ana Díaz / Beto Paz");
    expect(text).not.toContain("demora");
    expect(text).not.toContain("Aviso");
  });

  it("shows neither when both are empty", async () => {
    const text = await mount({
      ...fixture,
      status: { delayMinutes: null, notice: null, noticeUpdatedAt: null },
    });

    expect(text).toContain("Ana Díaz / Beto Paz");
    expect(text).not.toContain("demora");
    expect(text).not.toContain("Aviso");
  });
});

// Polling of the tournament in progress (issue 28), with fake timers: every
// 120 seconds while the tab is visible, none while it is hidden, and never
// for a finished tournament or one that went back to draft (404).
describe("TournamentFromEndpoint polling", () => {
  const INTERVAL = 120_000;
  const live = (notice: string | null) => ({
    ...fixture,
    status: { delayMinutes: null, notice, noticeUpdatedAt: null },
  });
  const ok = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200 });

  let hidden = false;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "Date"],
    });
    hidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (document as { hidden?: boolean }).hidden;
  });

  /** Lets pending fetches, their JSON and the renders settle. */
  const settle = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

  /** Moves the clock forward, firing timers and settling what they start. */
  const advance = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
    await settle();
  };

  const setHidden = async (value: boolean) => {
    hidden = value;
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();
  };

  /** Mounts the island; each fetch answers the next of `answers`. */
  async function mountPolling(...answers: (() => Response | Promise<never>)[]) {
    let call = 0;
    fetchMock = vi.fn(async () => {
      const answer = answers[Math.min(call, answers.length - 1)];
      call += 1;
      return answer();
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(<TournamentFromEndpoint src="/api/torneos/t.json" />);
    });
    await settle();
  }

  const text = () => container.textContent ?? "";

  it("refreshes the tournament in progress every 120 seconds, without a reload", async () => {
    await mountPolling(
      () => ok(live("Primer aviso")),
      () => ok(live("Segundo aviso"))
    );
    expect(text()).toContain("Primer aviso");

    await advance(INTERVAL - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/torneos/t.json");

    await advance(INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("refreshes the delay and the notice of the tournament in progress", async () => {
    await mountPolling(
      () => ok(live("Cancha 2 sin luz")),
      () =>
        ok({
          ...fixture,
          status: {
            delayMinutes: 30,
            notice: "Volvió la luz",
            noticeUpdatedAt: "2026-12-17T19:00:00.000Z",
          },
        })
    );
    expect(text()).toContain("Cancha 2 sin luz");
    expect(text()).not.toContain("demora");

    await advance(INTERVAL);

    expect(text()).toContain("Volvió la luz");
    expect(text()).not.toContain("Cancha 2 sin luz");
    expect(text()).toContain("Los partidos vienen con ~30 min de demora");
  });

  it("makes no request while the tab is hidden, then fetches once on return and resumes", async () => {
    await mountPolling(() => ok(live("Aviso")));

    await setHidden(true);
    await advance(5 * INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await setHidden(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await advance(INTERVAL - 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("on return within 120 seconds of the last fetch, waits out the rest", async () => {
    await mountPolling(() => ok(live("Aviso")));

    await advance(30_000);
    await setHidden(true);
    await advance(30_000);
    await setHidden(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await advance(INTERVAL - 60_000 - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the data on screen when a refresh fails, and retries at the next tick", async () => {
    await mountPolling(
      () => ok(live("Primer aviso")),
      () => Promise.reject(new TypeError("offline")),
      () => ok(live("Segundo aviso"))
    );

    await advance(INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(text()).toContain("Primer aviso");
    expect(text()).toContain("Ana Díaz / Beto Paz");
    expect(text()).not.toContain("No pudimos cargar");

    await advance(INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(text()).toContain("Segundo aviso");
  });

  it("stops polling on a 404 (the tournament went back to draft)", async () => {
    await mountPolling(
      () => ok(live("Aviso")),
      () =>
        new Response(JSON.stringify({ error: "not-found" }), { status: 404 })
    );

    await advance(INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(text()).toContain("Este torneo ya no está disponible.");

    await advance(5 * INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a finished tournament makes no periodic requests", async () => {
    await mountPolling(() => ok(fixture));
    expect(text()).toContain("Ana Díaz / Beto Paz");

    await advance(5 * INTERVAL);
    await setHidden(true);
    await setHidden(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops polling once the tournament is finished", async () => {
    await mountPolling(
      () => ok(live("Aviso")),
      () => ok(fixture)
    );

    await advance(INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(text()).not.toContain("Aviso");

    await advance(5 * INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops polling when the island unmounts", async () => {
    await mountPolling(() => ok(live("Aviso")));

    act(() => root.unmount());
    root = createRoot(container);
    await advance(5 * INTERVAL);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
