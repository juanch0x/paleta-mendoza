import { describe, expect, it } from "vitest";

import type { MatchAdminEntry } from "../../data/repositories/types";
import { eventoRecord, fakeEventos } from "../../tests/fake-eventos";
import { fakeMatches, storedMatch } from "../../tests/fake-matches";
import {
  fakeTournaments,
  tournamentRecord,
} from "../../tests/fake-tournaments";
import { HOME_EMPTY, homePage, homeRoute, type HomeView } from "./home";
import type { Panel } from "./tournaments";

// The panel's home: what each role sees in each state of the day, over
// in-memory stores that record every read.

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Ana Díaz", email: "op@example.com", role: "user" },
};

/** Saturday 13 February 2027, 18:00 in Mendoza. */
const NOW = new Date("2027-02-13T21:00:00Z");
const A = { pairId: 10, name: "Ana Díaz / Beto Paz" };
const B = { pairId: 11, name: "Caro Sosa / Dani Gil" };
const WON: [number, number][] = [
  [12, 8],
  [12, 10],
];

/** A match with both pairs, on the 13th unless `at` has a day. */
const match = (
  id: number,
  at: string | null,
  overrides: Partial<MatchAdminEntry> = {}
) =>
  storedMatch(id, {
    scheduledAt: at && at.length === 5 ? `2027-02-13T${at}` : at,
    sideA: A,
    sideB: B,
    ...overrides,
  });
const played = (id: number, at: string | null) => match(id, at, { sets: WON });

const live = (overrides = {}) =>
  tournamentRecord("apertura", {
    name: "Apertura",
    status: "in_progress",
    ...overrides,
  });
const liveEvento = (overrides = {}) =>
  eventoRecord("nucleo", {
    name: "Núcleo",
    status: "in_progress",
    ...overrides,
  });

function setup({
  torneos = [live()],
  eventos = [] as ReturnType<typeof eventoRecord>[],
  matches = [] as MatchAdminEntry[],
  eventoMatches = [] as MatchAdminEntry[],
  panel = admin as Panel | undefined,
  now = NOW,
} = {}) {
  const stores = {
    tournaments: fakeTournaments(torneos),
    eventos: fakeEventos(eventos),
    matches: fakeMatches(matches),
    eventoMatches: fakeMatches(eventoMatches),
  };
  const logged: string[] = [];
  const open = async () => {
    const result = await homePage({
      panel,
      tournaments: stores.tournaments.repository,
      eventos: stores.eventos.repository,
      matches: stores.matches.repository,
      eventoMatches: stores.eventoMatches.repository,
      now,
      log: message => logged.push(message),
    });
    if (result.kind !== "render") throw new Error(result.kind);
    return result;
  };
  return { ...stores, open, logged };
}

const cardsOf = (view: HomeView) => {
  if (!("cards" in view)) throw new Error(JSON.stringify(view));
  return view.cards;
};
/** The first card, read without a failure. */
async function card(options: Parameters<typeof setup>[0]) {
  const [first] = cardsOf((await setup(options).open()).view);
  if ("failure" in first) throw new Error("failed");
  return first;
}

describe("the home, with something in progress", () => {
  it("counts today's results and offers the next match, on a normal day", async () => {
    const result = await setup({
      torneos: [live({ delayMinutes: 20 })],
      matches: [played(1, "15:30"), match(2, "16:15"), match(3, "17:00")],
    }).open();

    expect(result.status).toBe(200);
    expect(result.view).toEqual({
      cards: [
        {
          id: "federation-apertura",
          name: "Apertura",
          about: "Torneo en curso · Regatas",
          matchesHref: "/admin/torneos/apertura/partidos",
          liveStatus: {
            href: "/admin/torneos/apertura/demora",
            summary: "Demora: 20 min",
          },
          today: "Hoy: 1 de 3 partidos con resultado",
          next: {
            when: "16:15",
            category: "Tercera",
            sides: ["Ana Díaz / Beto Paz", "Caro Sosa / Dani Gil"],
            undecided: false,
            later: false,
            link: {
              text: "Cargar",
              href: "/admin/torneos/apertura/partidos/2/resultado",
              label:
                "Cargar resultado del partido de las 16:15, Tercera, Zona A: Ana Díaz / Beto Paz contra Caro Sosa / Dani Gil. Apertura.",
            },
          },
        },
      ],
    });
  });

  it("warns of one forgotten match, and still offers the next one", async () => {
    const view = await card({
      matches: [match(1, "15:30"), played(2, "16:15"), match(3, "17:00")],
    });

    expect(view.forgotten).toMatchObject({
      title: "Quedó 1 partido sin cargar",
      match: { when: "15:30", later: false },
    });
    expect(view.forgotten).not.toHaveProperty("all");
    expect(view.next?.when).toBe("17:00");
  });

  it("counts several forgotten matches and shows the oldest, with its day", async () => {
    const view = await card({
      matches: [
        match(1, "2027-02-12T20:00"),
        match(2, "2027-02-11T21:30"),
        match(3, "17:00"),
      ],
    });

    expect(view.forgotten).toMatchObject({
      title: "Quedaron 2 partidos sin cargar",
      all: {
        href: "/admin/torneos/apertura/partidos?dia=todos&falta=si",
        text: "Ver los 2 sin cargar",
      },
      match: {
        when: "Jue 11 feb · 21:30",
        link: {
          // The list it goes back to opens on that day.
          href: "/admin/torneos/apertura/partidos/2/resultado?dia=2027-02-11",
          label: expect.stringContaining("Jueves 11 de febrero. Apertura."),
        },
      },
    });
  });

  it("shows the oldest forgotten match that takes a result", async () => {
    const view = await card({
      matches: [
        match(1, "2027-02-11T20:00", { sideB: null }),
        match(2, "2027-02-12T20:00"),
      ],
    });

    expect(view.forgotten?.title).toBe("Quedaron 2 partidos sin cargar");
    expect(view.forgotten?.match?.when).toBe("Vie 12 feb · 20:00");
  });

  it("sends a forgotten match with an undecided pair to its edit screen", async () => {
    const view = await card({
      matches: [match(1, "2027-02-12T20:00", { sideB: null })],
    });

    expect(view.forgotten?.title).toBe("Quedó 1 partido sin cargar");
    expect(view.forgotten?.match).toEqual({
      when: "Vie 12 feb · 20:00",
      category: "Tercera",
      sides: ["Ana Díaz / Beto Paz", "A definir"],
      undecided: true,
      later: false,
      link: {
        text: "Elegir parejas",
        href: "/admin/torneos/apertura/partidos/1?dia=2027-02-12",
        label:
          "Elegir parejas del partido de las 20:00, Tercera, Zona A: Ana Díaz / Beto Paz contra A definir. Viernes 12 de febrero. Apertura. Faltan las parejas para cargar el resultado.",
      },
    });
  });

  it("warns of nothing when nothing is loaded yet, however late it is", async () => {
    const view = await card({
      matches: [match(1, "09:00"), match(2, "10:00")],
    });

    expect(view.today).toBe("Hoy: 0 de 2 partidos con resultado");
    expect(view.forgotten).toBeUndefined();
    expect(view.next?.when).toBe("09:00");
  });

  it("offers nothing to load when everything is loaded", async () => {
    const view = await card({
      matches: [played(1, "15:30"), played(2, "16:15")],
    });

    expect(view.today).toBe("Hoy: 2 de 2 partidos con resultado");
    expect(view.done).toBe(
      "Ya están cargados todos los resultados del torneo."
    );
    expect(view.finish).toEqual({
      href: "/admin/torneos/apertura",
      value: "Abrir el torneo",
    });
    expect(view).not.toHaveProperty("next");
    expect(view).not.toHaveProperty("forgotten");
  });

  it("closes the day when only later matches are left", async () => {
    const view = await card({
      matches: [played(1, "15:30"), match(2, "2027-02-20T20:00")],
    });

    expect(view.today).toBe("Hoy: 1 de 1 partido con resultado");
    expect(view.done).toBe("Ya están cargados todos los resultados de hoy.");
    expect(view).not.toHaveProperty("finish");
    expect(view.next).toMatchObject({ later: true, link: { text: "Cargar" } });
  });

  it("says the tournament is complete on any later day", async () => {
    const view = await card({ matches: [played(1, "2027-02-12T20:00")] });

    expect(view).not.toHaveProperty("today");
    expect(view.done).toBe(
      "Ya están cargados todos los resultados del torneo."
    );
  });

  it.each([
    ["an undated match", match(2, null)],
    ["an undecided match", match(2, "2027-02-20T20:00", { sideB: null })],
  ])("is not complete with %s left", async (_, left) => {
    const view = await card({ matches: [played(1, "15:30"), left] });

    expect(view.done).toBe("Ya están cargados todos los resultados de hoy.");
    expect(view).not.toHaveProperty("finish");
  });

  it("does not call a day done with nothing loaded or no matches", async () => {
    expect(await card({ matches: [match(1, "15:30")] })).not.toHaveProperty(
      "done"
    );
    expect(await card({ matches: [] })).not.toHaveProperty("done");
  });

  it("says 1 partido, in the singular", async () => {
    const view = await card({ matches: [match(1, "15:30")] });

    expect(view.today).toBe("Hoy: 0 de 1 partido con resultado");
  });

  it("gives the next match's day when today has none", async () => {
    const view = await card({
      matches: [
        played(1, "2027-02-12T20:00"),
        match(2, "2027-02-20T20:00"),
        match(3, "2027-02-27T20:00"),
      ],
    });

    expect(view.today).toBe(
      "Hoy no hay partidos. El próximo es el sábado 20 de febrero."
    );
    expect(view.next?.when).toBe("Sáb 20 feb · 20:00");
  });

  it("promises no next match when there is none", async () => {
    expect((await card({ matches: [match(1, null)] })).today).toBe(
      "Hoy no hay partidos."
    );
    expect((await card({ matches: [] })).today).toBe(
      "Todavía no hay partidos cargados."
    );
  });

  it("skips a next match with an undecided pair", async () => {
    const view = await card({
      matches: [
        match(1, "15:30", { sideA: null }),
        match(2, "16:15", { sideB: null }),
        match(3, "17:00"),
      ],
    });

    expect(view.next?.when).toBe("17:00");
    expect(view.forgotten).toBeUndefined();
  });

  it("leaves undated matches for last, and never calls them forgotten", async () => {
    const undated = match(1, null);
    const both = await card({
      matches: [undated, played(2, "15:30"), match(3, "17:00")],
    });
    expect(both.next?.when).toBe("17:00");
    expect(both.forgotten).toBeUndefined();

    const alone = await card({ matches: [undated, played(2, "15:30")] });
    expect(alone.next?.when).toBe("Sin fecha");
    expect(alone.next?.link?.label).toContain("sin fecha, Tercera");
    expect(alone.next?.link?.href).toBe(
      // Today's list, the default one, would not hold it.
      "/admin/torneos/apertura/partidos/1/resultado?dia=todos"
    );
  });

  it("says what it waits for when no match left has both pairs", async () => {
    const view = await card({
      matches: [played(1, "15:30"), match(2, "17:00", { sideB: null })],
    });

    expect(view.today).toBe("Hoy: 1 de 2 partidos con resultado");
    expect(view.next).toEqual({
      when: "17:00",
      category: "Tercera",
      sides: ["Ana Díaz / Beto Paz", "A definir"],
      undecided: true,
      later: false,
      link: {
        text: "Elegir parejas",
        href: "/admin/torneos/apertura/partidos/2",
        label:
          "Elegir parejas del partido de las 17:00, Tercera, Zona A: Ana Díaz / Beto Paz contra A definir. Apertura. Faltan las parejas para cargar el resultado.",
      },
    });
  });

  it("never passes over a day whose matches wait for their pairs", async () => {
    const view = await card({
      matches: [
        match(1, "2027-02-20T20:00", { sideB: null }),
        match(2, "2027-02-27T20:00"),
      ],
    });

    expect(view.today).toBe(
      "Hoy no hay partidos. El próximo es el sábado 20 de febrero."
    );
    expect(view.next).toMatchObject({
      when: "Sáb 20 feb · 20:00",
      link: { text: "Elegir parejas" },
    });

    const today = await card({
      matches: [
        match(1, "17:00", { sideB: null }),
        match(2, "2027-02-20T20:00"),
      ],
    });
    expect(today.next).toMatchObject({ when: "17:00", later: false });
  });

  it("names one next day when the first one is already loaded", async () => {
    const view = await card({
      matches: [played(1, "2027-02-20T20:00"), match(2, "2027-02-27T20:00")],
    });

    expect(view.today).toBe("Hoy no hay partidos.");
    expect(view.next?.when).toBe("Sáb 27 feb · 20:00");
  });

  it("offers to load a match missed on a day played ahead of its date", async () => {
    const view = await card({
      matches: [match(1, "2027-02-14T10:00"), played(2, "2027-02-14T12:00")],
    });

    expect(view.forgotten?.match).toMatchObject({
      later: false,
      link: { text: "Cargar" },
    });
  });

  it("names an evento, not a torneo, when all of it is loaded", async () => {
    const { open } = setup({
      torneos: [],
      eventos: [liveEvento()],
      eventoMatches: [played(7, "17:30")],
    });

    expect(cardsOf((await open()).view)[0]).toMatchObject({
      done: "Ya están cargados todos los resultados del evento.",
      finish: { href: "/admin/eventos/nucleo", value: "Abrir el evento" },
    });
  });

  it("changes day at midnight in Mendoza, not in UTC", async () => {
    const matches = [match(1, "22:00")];

    // 23:59 on the 13th in Mendoza: already the 14th in UTC.
    const before = await card({
      matches,
      now: new Date("2027-02-14T02:59:00Z"),
    });
    expect(before.today).toBe("Hoy: 0 de 1 partido con resultado");
    expect(before.forgotten).toBeUndefined();

    const after = await card({
      matches,
      now: new Date("2027-02-14T03:00:00Z"),
    });
    expect(after.today).toBe("Hoy no hay partidos.");
    expect(after.forgotten?.title).toBe("Quedó 1 partido sin cargar");
  });

  it("puts the torneo before the eventos, each over its own matches", async () => {
    const { open } = setup({
      eventos: [liveEvento()],
      matches: [match(1, "15:30")],
      eventoMatches: [match(7, "17:30")],
    });
    const cards = cardsOf((await open()).view);

    expect(cards.map(c => [c.about, c.matchesHref])).toEqual([
      ["Torneo en curso · Regatas", "/admin/torneos/apertura/partidos"],
      ["Evento en curso · GYE", "/admin/eventos/nucleo/partidos"],
    ]);
    expect(cards[1]).toMatchObject({
      next: { link: { href: "/admin/eventos/nucleo/partidos/7/resultado" } },
      liveStatus: { href: "/admin/eventos/nucleo/demora" },
    });
  });

  it("leaves out drafts and finished ones", async () => {
    const { open } = setup({
      torneos: [
        live(),
        tournamentRecord("clausura"),
        tournamentRecord("viejo", { status: "finished" }),
      ],
      eventos: [eventoRecord("borrador")],
    });

    expect(cardsOf((await open()).view).map(c => c.name)).toEqual(["Apertura"]);
  });

  it("reads each list once, the matches once and one row per match shown", async () => {
    const { open, tournaments, eventos, matches, eventoMatches } = setup({
      eventos: [liveEvento()],
      matches: [
        match(1, "2027-02-12T20:00"),
        match(2, "2027-02-12T21:00"),
        match(3, "17:00"),
        match(4, "18:00"),
      ],
      eventoMatches: [played(7, "17:30")],
    });
    await open();

    expect(tournaments.calls).toEqual(["list"]);
    expect(eventos.calls).toEqual(["list"]);
    expect(matches.calls).toEqual([
      "facts apertura",
      "get apertura 1",
      "get apertura 3",
    ]);
    expect(eventoMatches.calls).toEqual(["facts nucleo"]);
  });
});

describe("the home, for an operator", () => {
  it("shows only what is assigned to them, with its delay and notice", async () => {
    const { open, tournaments, eventos } = setup({
      panel: operator,
      torneos: [live()],
      eventos: [
        liveEvento({ operatorIds: ["u2"], notice: "Cancha 2 sin luz" }),
        eventoRecord("ajeno", { status: "in_progress", operatorIds: ["u9"] }),
      ],
    });
    const cards = cardsOf((await open()).view);

    expect(cards.map(c => c.name)).toEqual(["Núcleo"]);
    expect(cards[0].liveStatus).toEqual({
      href: "/admin/eventos/nucleo/demora",
      summary: "Aviso: Cancha 2 sin luz",
    });
    expect(tournaments.calls).toEqual(["listAssignedTo u2"]);
    expect(eventos.calls).toEqual(["listAssignedTo"]);
  });

  it("lets them choose the pairs of a match, and never finish", async () => {
    const torneos = [live({ operatorIds: ["u2"] })];
    const waiting = await card({
      panel: operator,
      torneos,
      matches: [match(1, "17:00", { sideB: null })],
    });
    expect(waiting.next?.link?.text).toBe("Elegir parejas");

    const complete = await card({
      panel: operator,
      torneos,
      matches: [played(1, "15:30")],
    });
    expect(complete.done).toBeDefined();
    expect(complete).not.toHaveProperty("finish");
  });

  it.each([
    ["nothing assigned", []],
    ["only a draft assigned", [live({ status: "draft", operatorIds: ["u2"] })]],
  ])("gives a message and no draft, with %s", async (_, torneos) => {
    const { view } = await setup({ panel: operator, torneos }).open();

    expect(view).toEqual({
      empty: HOME_EMPTY.operator,
      hint: HOME_EMPTY.operatorHint,
    });
  });
});

describe("the home, for the admin with nothing in progress", () => {
  it("offers the most recent draft torneo, before any evento", async () => {
    const { view } = await setup({
      torneos: [
        tournamentRecord("primero"),
        tournamentRecord("segundo", { name: "Segundo" }),
        tournamentRecord("viejo", { status: "finished" }),
      ],
      eventos: [eventoRecord("borrador")],
    }).open();

    expect(view).toEqual({
      empty: HOME_EMPTY.admin,
      draft: {
        name: "Segundo",
        about: "Torneo · Regatas",
        href: "/admin/torneos/segundo",
      },
    });
  });

  it("offers a draft evento when there is no draft torneo", async () => {
    const { view } = await setup({
      torneos: [],
      eventos: [eventoRecord("borrador")],
    }).open();

    expect(view).toMatchObject({ draft: { href: "/admin/eventos/borrador" } });
  });

  it("says there is nothing without any draft", async () => {
    const { view } = await setup({ torneos: [] }).open();

    expect(view).toEqual({
      empty: HOME_EMPTY.admin,
      hint: HOME_EMPTY.adminHint,
    });
  });
});

describe("the home, when a read fails", () => {
  it("says so when neither list can be read", async () => {
    const home = setup();
    home.tournaments.state.fails = true;
    home.eventos.state.fails = true;

    expect(await home.open()).toMatchObject({
      status: 503,
      view: { failure: "load" },
    });
    expect(home.logged.join()).not.toContain("network connection lost");
  });

  it("never says nothing is in progress when one list was not read", async () => {
    const home = setup({ torneos: [] });
    home.eventos.state.fails = true;

    expect(await home.open()).toMatchObject({
      status: 503,
      view: { failure: "load" },
    });
  });

  it("keeps the torneo's card and says the eventos are missing", async () => {
    const home = setup();
    home.eventos.state.fails = true;
    const { status, view } = await home.open();

    expect(status).toBe(200);
    expect(view).toMatchObject({
      unread: "eventos",
      cards: [{ name: "Apertura" }],
    });
  });

  it("gives no count on the card whose matches fail, and keeps the other", async () => {
    const home = setup({
      eventos: [liveEvento()],
      eventoMatches: [match(7, "17:30")],
    });
    home.matches.state.fails = true;
    const [torneo, evento] = cardsOf((await home.open()).view);

    expect(torneo).toMatchObject({
      failure: "load",
      matchesHref: "/admin/torneos/apertura/partidos",
    });
    expect(torneo).not.toHaveProperty("today");
    expect(evento).toMatchObject({
      today: "Hoy: 0 de 1 partido con resultado",
    });
    expect(home.logged).toHaveLength(1);
  });
});

describe("the home, when only a match's names fail", () => {
  it("says the card failed instead of leaving the match out", async () => {
    const { matches, ...home } = setup({ matches: [match(1, "17:00")] });
    matches.repository.get = () => Promise.reject(new Error("lost"));

    expect(cardsOf((await home.open()).view)[0]).toMatchObject({
      failure: "load",
    });
    expect(home.logged).toHaveLength(1);
  });
});

describe("the home's gate", () => {
  it.each([
    ["no user", undefined],
    [
      "a user without a panel role",
      { ...operator, user: { ...operator.user, role: "superadmin" } },
    ],
  ])("refuses %s before making any repository", async (_, panel) => {
    const never = () => Promise.reject(new Error("read"));
    const outcome = await homeRoute(
      {
        locals: { panel } as { panel?: Panel },
        request: new Request("https://paleta.example.com/admin"),
        params: {},
      },
      {
        tournaments: never,
        eventos: never,
        matches: never,
        eventoMatches: never,
      }
    );

    expect(outcome.response?.status).toBe(403);
  });
});
