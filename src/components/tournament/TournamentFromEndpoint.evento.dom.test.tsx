// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInMemoryEventoRepository } from "@/data/repositories/memory";
import { tournamentDataOf } from "@/data/tournament-data";
import { STORED_EVENTOS } from "@/tests/evento-fixtures";
import TournamentFromEndpoint, {
  type EventoView,
} from "./TournamentFromEndpoint";

// The island on an evento page (issue 34): the endpoint's evento rendered
// as its Sheets page did, with its header, search and categories in their
// order, each result under its own category's scoring.

const identity = {
  eyebrow: "Torneo",
  name: "Copa Verano",
  hostClubName: "Gimnasia y Esgrima",
  clubId: "gimnasia-y-esgrima" as const,
  generalHref: "/eventos/copa-verano/",
  agendaHref: "/eventos/copa-verano/agenda/",
};

const payloadOf = async (slug: string) =>
  tournamentDataOf(
    (await createInMemoryEventoRepository(STORED_EVENTOS).get(slug))!
  );

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount(
  answer: () => Response,
  view: EventoView["view"] = "general"
) {
  const fetch = vi.fn(async () => answer());
  vi.stubGlobal("fetch", fetch);
  await act(async () => {
    root.render(
      <TournamentFromEndpoint
        src="/api/eventos/copa-verano.json"
        evento={{ view, identity }}
      />
    );
  });
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  return fetch;
}

const ok = (body: unknown) => () =>
  new Response(JSON.stringify(body), { status: 200 });

describe("TournamentFromEndpoint on an evento page", () => {
  it("shows the evento's header, search and categories in their order", async () => {
    await mount(ok(await payloadOf("copa-verano")));
    const text = container.textContent ?? "";
    expect(text).toContain("Copa Verano");
    expect(text).toContain("Gimnasia y Esgrima");
    expect(text).toContain("¿Cuándo juego?");
    const headings = [...container.querySelectorAll("h2[id^=category-]")].map(
      h => h.textContent
    );
    expect(headings).toEqual(["Goma", "Primera"]);
  });

  it("shows each result under its own category's scoring", async () => {
    await mount(ok(await payloadOf("copa-verano")));
    const goma = container.querySelector("[aria-labelledby='category-Goma']");
    const primera = container.querySelector(
      "[aria-labelledby='category-Primera']"
    );
    // The same "21-15": a Goma final, an error in Primera (best of three to 12).
    expect(goma?.textContent).toContain("21");
    expect(goma?.textContent).not.toContain("Error de carga");
    expect(primera?.textContent).toContain("Error de carga(resultado: 21-15)");
  });

  it("renders the agenda view with the evento's header", async () => {
    await mount(ok(await payloadOf("copa-verano")), "agenda");
    const text = container.textContent ?? "";
    expect(text).toContain("Agenda por día");
    expect(text).toContain("Copa Verano");
  });

  it("shows the delay and notice of an evento in progress, and refreshes them with the poll", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "setTimeout", "clearTimeout", "Date"],
    });
    vi.spyOn(Math, "random").mockReturnValue(0.5); // no jitter
    const first = await payloadOf("torneo-otono");
    const later = {
      ...first,
      status: {
        delayMinutes: 30,
        notice: "Pasamos a la cancha 3",
        noticeUpdatedAt: "2027-03-07T14:00:00.000Z",
      },
    };
    let call = 0;
    const fetch = vi.fn(
      async () =>
        new Response(JSON.stringify(call++ === 0 ? first : later), {
          status: 200,
        })
    );
    vi.stubGlobal("fetch", fetch);
    await act(async () => {
      root.render(
        <TournamentFromEndpoint
          src="/api/eventos/torneo-otono.json"
          evento={{ view: "general", identity }}
        />
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(container.textContent).toContain("Se juega en la cancha 2");
    expect(container.textContent).toContain(
      "Los partidos vienen con ~15 min de demora"
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Pasamos a la cancha 3");
    expect(container.textContent).toContain(
      "Los partidos vienen con ~30 min de demora"
    );
    expect(container.textContent).not.toContain("Se juega en la cancha 2");

    // No live dot for eventos (issue 39): the island asks only its own
    // endpoint, never the header's /api/torneo-en-juego.json.
    for (const [url] of fetch.mock.calls as unknown as [string][])
      expect(url).toBe("/api/eventos/torneo-otono.json");
  });

  it("an agenda left open past midnight moves to the new day on the next poll", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "setTimeout", "clearTimeout", "Date"],
    });
    vi.spyOn(Math, "random").mockReturnValue(0.5); // no jitter
    // 23:59 on Thursday 17 December in Mendoza (UTC-3).
    vi.setSystemTime(new Date("2026-12-18T02:59:00.000Z"));
    const body = await payloadOf("torneo-otono");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
    );
    await act(async () => {
      root.render(
        <TournamentFromEndpoint
          src="/api/eventos/torneo-otono.json"
          evento={{ view: "agenda", identity }}
        />
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(container.textContent).toContain("jueves, 17 de diciembre");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(container.textContent).toContain("viernes, 18 de diciembre");
  });

  it("a finished evento does not poll", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "setTimeout", "clearTimeout", "Date"],
    });
    const body = await payloadOf("copa-verano");
    const fetch = vi.fn(async () => ok(body)());
    vi.stubGlobal("fetch", fetch);
    await act(async () => {
      root.render(
        <TournamentFromEndpoint
          src="/api/eventos/copa-verano.json"
          evento={{ view: "general", identity }}
        />
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(container.textContent).toContain("Copa Verano");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("links home when the evento is gone", async () => {
    await mount(
      () =>
        new Response(JSON.stringify({ error: "not-found" }), { status: 404 })
    );
    const link = container.querySelector("a");
    expect(container.textContent).toContain(
      "Este torneo ya no está disponible"
    );
    expect(link?.getAttribute("href")).toBe("/");
  });
});
