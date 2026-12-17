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
    expect(text).toContain("Aviso (actualizado 15:40):");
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
