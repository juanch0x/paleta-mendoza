// @vitest-environment jsdom
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import HomePage from "../pages/admin/index.astro";
import { HOME_FAILURES } from "../server/admin/home";
import { eventoRecord, fakeEventos } from "./fake-eventos";
import { fakeMatches, storedMatch } from "./fake-matches";
import { fakeTournaments, tournamentRecord } from "./fake-tournaments";

// The panel's home as the browser gets it, over in-memory stores. What each
// state holds is decided in src/server/admin/home.ts (home.test.ts); this
// pins what the page does with it.

type Panel = NonNullable<App.Locals["panel"]>;

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Ana Díaz", email: "op@example.com", role: "user" },
};

const stores = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("../server/admin/database", () => ({
  tournamentAdminRepository: async () => stores.tournaments,
  eventoAdminRepository: async () => stores.eventos,
  matchAdminRepository: async () => stores.matches,
  eventoMatchAdminRepository: async () => stores.eventoMatches,
}));

const sides = {
  sideA: { pairId: 10, name: "Ana Díaz / Beto Paz" },
  sideB: { pairId: 11, name: "Caro Sosa / Dani Gil" },
};
// Far from any clock the test runs at.
const matches = [
  storedMatch(1, { scheduledAt: "2020-02-08T15:30", ...sides }),
  storedMatch(2, { scheduledAt: "2020-02-08T16:15", ...sides, sideB: null }),
  storedMatch(3, { scheduledAt: "2090-02-11T17:00", ...sides }),
];

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create({
    astroConfig: { site: "https://paleta.example.com" },
  });
});

function fill({
  torneos = [
    tournamentRecord("apertura", { name: "Apertura", status: "in_progress" }),
  ],
  eventos = [] as ReturnType<typeof eventoRecord>[],
  stored = matches,
} = {}) {
  const fakes = {
    tournaments: fakeTournaments(torneos),
    eventos: fakeEventos(eventos),
    matches: fakeMatches(stored),
    eventoMatches: fakeMatches([]),
  };
  for (const [name, fake] of Object.entries(fakes))
    stores[name] = fake.repository;
  return fakes;
}
beforeEach(() => void fill());

async function open(panel: Panel | undefined) {
  const response = await container.renderToResponse(HomePage, {
    locals: (panel ? { panel } : {}) as App.Locals,
    request: new Request("https://paleta.example.com/admin"),
    partial: false,
  });
  const document = new DOMParser().parseFromString(
    await response.text(),
    "text/html"
  );
  return {
    status: response.status,
    document,
    main: document.getElementById("main-content")!,
  };
}

const text = (element: Element | null) =>
  (element?.textContent ?? "").replace(/\s+/g, " ").trim();
/** Each link of `root`: its name for a screen reader, and where it goes. */
const links = (root: Element) =>
  [...root.querySelectorAll("a")].map(a => [
    a.getAttribute("aria-label") ?? text(a).replace(" ›", ""),
    a.getAttribute("href"),
  ]);

describe("the panel's home", () => {
  it("opens with what is in progress, and every link says of what", async () => {
    const { status, document, main } = await open(admin);

    expect(status).toBe(200);
    expect(document.title).toMatch(/^Inicio \| Administración \| /);
    expect(text(main.querySelector("h1"))).toBe("Inicio");
    expect([...main.querySelectorAll("h2, h3")].map(text)).toEqual([
      "Apertura",
      "Quedaron 2 partidos sin cargar",
      "Próximo partido",
    ]);
    const pairs = "Ana Díaz / Beto Paz contra Caro Sosa / Dani Gil.";
    expect(links(main)).toEqual([
      [
        `Cargar resultado del partido de las 15:30, Tercera, Zona A: ${pairs} Sábado 8 de febrero. Apertura.`,
        "/admin/torneos/apertura/partidos/1/resultado?dia=2020-02-08",
      ],
      [
        "Ver los 2 sin cargar de Apertura",
        "/admin/torneos/apertura/partidos?dia=todos&falta=si",
      ],
      [
        `Cargar resultado del partido de las 17:00, Tercera, Zona A: ${pairs} Sábado 11 de febrero. Apertura.`,
        "/admin/torneos/apertura/partidos/3/resultado?dia=2090-02-11",
      ],
      [
        "Ver todos los partidos de Apertura",
        "/admin/torneos/apertura/partidos",
      ],
      [
        "Demora y aviso de Apertura Sin demora ni aviso",
        "/admin/torneos/apertura/demora",
      ],
    ]);
  });

  it("has no filled button, account block or list of sections", async () => {
    const { main } = await open(admin);

    expect(main.querySelector(".bg-accent")).toBeNull();
    expect(text(main)).not.toContain(admin.user.email);
    expect(text(main)).not.toContain("Pantallas");
  });

  it("offers the admin the draft when nothing is in progress", async () => {
    fill({ torneos: [tournamentRecord("clausura", { name: "Clausura" })] });
    const { main } = await open(admin);

    expect(text(main.querySelector("h1"))).toBe("Inicio");
    expect(text(main)).toContain("Borrador");
    expect(links(main)).toEqual([
      ["Seguir preparándolo Clausura", "/admin/torneos/clausura"],
    ]);
  });

  it("tells an operator without tournaments what will show up here", async () => {
    const { status, main } = await open(operator);

    expect(status).toBe(200);
    expect(text(main)).toBe(
      "Inicio No tenés torneos ni eventos en curso. Cuando empiece uno que tengas asignado, va a aparecer acá."
    );
  });

  it("says a failed read with a retry, and keeps the menu", async () => {
    const { tournaments, eventos } = fill();
    tournaments.state.fails = eventos.state.fails = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { status, document, main } = await open(admin);
    log.mockRestore();

    expect(status).toBe(503);
    expect(text(main)).toContain("No se pudo cargar");
    expect(links(main)).toEqual([["Volver a intentar", "/admin"]]);
    expect(
      [...document.querySelectorAll("[data-panel-bar] a")].map(text)
    ).toEqual(["Inicio", "Torneos", "Eventos", "Más"]);
  });

  it("gives no count on a card whose matches fail", async () => {
    fill().matches.state.fails = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { main } = await open(admin);
    log.mockRestore();

    expect(text(main)).toContain("No pudimos cargar los partidos.");
    expect(text(main)).not.toMatch(/Hoy|sin cargar|Próximo/);
    expect(links(main).map(([name]) => name)).toEqual([
      "Volver a intentar",
      "Ver todos los partidos de Apertura",
      "Demora y aviso de Apertura Sin demora ni aviso",
    ]);
  });

  it("warns that a list is missing, next to the other's cards", async () => {
    fill().eventos.state.fails = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { status, main } = await open(admin);
    log.mockRestore();

    expect(status).toBe(200);
    expect(text(main)).toContain("No pudimos cargar los eventos.");
    expect(links(main)[0]).toEqual(["Volver a intentar", "/admin"]);
    expect(text(main.querySelector("h2"))).toBe("Apertura");
  });

  it("gives the shape of a button only to what can be loaded now", async () => {
    const { main } = await open(admin);
    const [forgotten, later] = [...main.querySelectorAll("[data-action]")];

    expect(text(forgotten)).toBe("Cargar");
    expect(forgotten.classList).toContain("border-2");
    expect(text(later)).toBe("Cargar");
    expect(later.classList).not.toContain("border-2");
    expect(main.querySelector("a a, a button")).toBeNull();
  });

  it("closes a complete tournament, with the way to finish it", async () => {
    fill({ stored: [{ ...matches[0], sets: [[12, 8]] }] });
    const { main } = await open(admin);

    expect(text(main)).toContain(
      "Ya están cargados todos los resultados del torneo."
    );
    expect(links(main)[0]).toEqual([
      "Abrir el torneo Apertura Si no faltan partidos, ahí podés terminarlo.",
      "/admin/torneos/apertura",
    ]);
  });

  it("never blames the reader's connection for a failed read", () => {
    expect(Object.values(HOME_FAILURES).join()).not.toMatch(/conexión/i);
  });

  it("explains a forgotten match with no pairs, and where to choose them", async () => {
    fill({ stored: [matches[1]] });
    const { main } = await open(admin);

    expect(text(main)).toContain(
      "Faltan las parejas para cargar el resultado."
    );
    expect(links(main).map(([, href]) => href)).toEqual([
      "/admin/torneos/apertura/partidos/2?dia=2020-02-08",
      "/admin/torneos/apertura/partidos",
      "/admin/torneos/apertura/demora",
    ]);
  });

  it("marks its content in every state, to be read again on return", async () => {
    const marked = async (panel: Panel) =>
      text((await open(panel)).main.querySelector("[data-panel-home]"));

    expect(await marked(admin)).toContain("Apertura");
    expect(await marked(operator)).toContain("No tenés torneos ni eventos");
    const { tournaments, eventos } = fill();
    tournaments.state.fails = eventos.state.fails = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await marked(admin)).toContain("No se pudo cargar");
    log.mockRestore();
  });

  it("answers 403 without a panel user", async () => {
    expect((await open(undefined)).status).toBe(403);
  });
});
