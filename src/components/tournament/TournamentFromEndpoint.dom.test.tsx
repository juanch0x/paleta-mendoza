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
      // The polling clock's day, so the agenda view lists it too.
      fecha: "2026-12-17",
      hora: "19:00",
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
// 120 seconds while the tab is visible and in use, none while it is hidden
// or idle, one at a time, and never for a finished tournament or one that
// went back to draft (404). An evento in progress polls through the same
// module with the same rules (issue 39), so every case runs on both kinds.
const evento = {
  view: "general" as const,
  identity: {
    eyebrow: "Torneo",
    name: "Copa Verano",
    hostClubName: "Gimnasia y Esgrima",
    clubId: "gimnasia-y-esgrima" as const,
    generalHref: "/eventos/copa-verano/",
    agendaHref: "/eventos/copa-verano/agenda/",
  },
};
const KINDS = [
  {
    kind: "torneo",
    src: "/api/torneos/t.json",
    island: () => <TournamentFromEndpoint src="/api/torneos/t.json" />,
  },
  {
    kind: "evento",
    src: "/api/eventos/copa-verano.json",
    island: () => (
      <TournamentFromEndpoint
        src="/api/eventos/copa-verano.json"
        evento={evento}
      />
    ),
  },
  {
    kind: "evento agenda",
    src: "/api/eventos/copa-verano.json",
    island: () => (
      <TournamentFromEndpoint
        src="/api/eventos/copa-verano.json"
        evento={{ ...evento, view: "agenda" }}
      />
    ),
  },
];

describe.each(KINDS)(
  "TournamentFromEndpoint polling ($kind)",
  ({ src, island }) => {
    const INTERVAL = 120_000;
    const IDLE = 30 * 60_000;
    const live = (notice: string | null, nombre = pareja.nombre) => {
      const renamed = { ...pareja, nombre };
      return {
        parejas: [renamed],
        partidos: [
          {
            ...fixture.partidos[0],
            a: { tipo: "pareja", pareja: renamed },
          },
        ],
        status: { delayMinutes: null, notice, noticeUpdatedAt: null },
      };
    };
    const ok = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200 });
    const status = (code: number) => () =>
      new Response(JSON.stringify({ error: "x" }), { status: code });
    const never = () => new Promise<Response>(() => {});

    let hidden = false;
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      vi.useFakeTimers({
        toFake: ["setTimeout", "clearTimeout", "setInterval", "Date"],
      });
      // 2026-12-17 18:00 in Argentina (UTC-3).
      vi.setSystemTime(new Date("2026-12-17T21:00:00.000Z"));
      // No jitter: 0.5 shifts each wait by 0 (tested in live-polling.dom.test).
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      hidden = false;
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => hidden,
      });
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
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

    const interact = async () => {
      await act(async () => {
        document.dispatchEvent(new Event("pointerdown"));
      });
      await settle();
    };

    type Answer = () => Response | Promise<Response>;

    /** Mounts the island; each fetch answers the next of `answers`. */
    async function mountPolling(...answers: Answer[]) {
      let call = 0;
      fetchMock = vi.fn(async () => {
        const answer = answers[Math.min(call, answers.length - 1)];
        call += 1;
        return answer();
      });
      vi.stubGlobal("fetch", fetchMock);
      await act(async () => {
        root.render(island());
      });
      await settle();
    }

    const text = () => container.textContent ?? "";
    const STALE = "No pudimos actualizar. Mostramos los datos de las";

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
      expect(fetchMock).toHaveBeenLastCalledWith(
        src,
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );

      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("shows the refreshed fixture, such as a pair loaded in the admin", async () => {
      await mountPolling(
        () => ok(live("Aviso")),
        () => ok(live("Aviso", "Ana Díaz / Ceci Luna"))
      );
      expect(text()).toContain("Ana Díaz / Beto Paz");

      await advance(INTERVAL);

      expect(text()).toContain("Ana Díaz / Ceci Luna");
      expect(text()).not.toContain("Beto Paz");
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

    it("mounted in a hidden tab, makes no request until it becomes visible", async () => {
      hidden = true;
      await mountPolling(() => ok(live("Aviso")));

      await advance(5 * INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await setHidden(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("a duplicate visibility change to visible fetches only once", async () => {
      await mountPolling(() => ok(live("Aviso")));
      await setHidden(true);
      await advance(3 * INTERVAL);

      await setHidden(false);
      await setHidden(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("a visibility return while a refresh is in flight starts no second one", async () => {
      await mountPolling(() => ok(live("Aviso")), never);

      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await setHidden(true);
      await advance(5_000);
      await setHidden(false);

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("keeps the data on screen when a refresh fails, and retries after twice the wait", async () => {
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

      await advance(2 * INTERVAL - 1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await advance(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(text()).toContain("Segundo aviso");
    });

    it("goes back to 120 seconds after a refresh that works", async () => {
      await mountPolling(
        () => ok(live("Aviso")),
        status(500),
        () => ok(live("Aviso"))
      );

      await advance(INTERVAL);
      await advance(2 * INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it("keeps the data on a 500 or a malformed payload on refresh", async () => {
      await mountPolling(
        () => ok(live("Aviso")),
        status(500),
        () => ok({ parejas: "no" })
      );

      await advance(INTERVAL);
      expect(text()).toContain("Aviso");
      await advance(2 * INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(text()).toContain("Aviso");
      expect(text()).toContain("Ana Díaz / Beto Paz");
    });

    it("after two failed refreshes in a row, says the data is stale until the next success", async () => {
      await mountPolling(
        () => ok(live("Aviso")),
        status(500),
        status(500),
        () => ok(live("Aviso"))
      );

      await advance(INTERVAL);
      expect(text()).not.toContain(STALE);

      await advance(2 * INTERVAL);
      expect(text()).toContain(`${STALE} 18:00.`);

      // Backed off to 480 seconds, then the refresh works.
      await advance(4 * INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(text()).not.toContain(STALE);
    });

    it("counts a request with no answer in 15 seconds as failed, and polls again later", async () => {
      await mountPolling(() => ok(live("Aviso")), never);

      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await advance(15_000);
      expect(text()).not.toContain(STALE);

      await advance(2 * INTERVAL - 1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await advance(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await advance(15_000);
      expect(text()).toContain(`${STALE} 18:00.`);
      expect(text()).toContain("Aviso");

      await advance(4 * INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it("stops polling on a 404 (the tournament went back to draft)", async () => {
      await mountPolling(() => ok(live("Aviso")), status(404));

      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(text()).toContain("Este torneo ya no está disponible.");

      await advance(5 * INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("stops polling on a 404 answered to the visibility-return fetch", async () => {
      await mountPolling(() => ok(live("Aviso")), status(404));
      await setHidden(true);
      await advance(3 * INTERVAL);

      await setHidden(false);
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

    it("does not poll after a failed first load", async () => {
      await mountPolling(status(500));
      expect(text()).toContain("No pudimos cargar el torneo");

      await advance(5 * INTERVAL);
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

    it("stops after 30 minutes with no interaction, and resumes on one", async () => {
      await mountPolling(() => ok(live("Aviso")));

      await advance(IDLE);
      const atIdle = fetchMock.mock.calls.length;
      expect(atIdle).toBe(IDLE / INTERVAL); // the tick at 30 min is skipped
      await advance(10 * INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(atIdle);

      await interact();
      expect(fetchMock).toHaveBeenCalledTimes(atIdle + 1);
      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(atIdle + 2);
    });

    it("keeps polling while someone uses the page", async () => {
      await mountPolling(() => ok(live("Aviso")));

      for (let minute = 0; minute < 40; minute += 10) {
        await advance(10 * 60_000);
        await interact();
      }

      expect(fetchMock).toHaveBeenCalledTimes(1 + 20);
    });

    it("an idle page resumes on a visibility return too", async () => {
      await mountPolling(() => ok(live("Aviso")));
      await advance(IDLE + 10 * INTERVAL);
      const atIdle = fetchMock.mock.calls.length;

      await setHidden(true);
      await setHidden(false);

      expect(fetchMock).toHaveBeenCalledTimes(atIdle + 1);
    });

    it("navigating away and back twice (ClientRouter unmounts the island) leaves one poller", async () => {
      await mountPolling(() => ok(live("Aviso")));
      for (let visit = 0; visit < 2; visit++) {
        act(() => root.unmount());
        root = createRoot(container);
        await act(async () => {
          root.render(island());
        });
        await settle();
      }
      expect(fetchMock).toHaveBeenCalledTimes(3); // one load per visit

      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      await advance(INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(5);
    });

    it("stops polling when the island unmounts", async () => {
      await mountPolling(() => ok(live("Aviso")));

      act(() => root.unmount());
      root = createRoot(container);
      await advance(5 * INTERVAL);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  }
);
