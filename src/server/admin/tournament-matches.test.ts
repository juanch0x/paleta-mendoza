import { describe, expect, it } from "vitest";

import { MATCH_MESSAGES } from "../../domain/match-validation";
import type {
  MatchAdminEntry,
  TournamentAdminRecord,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import {
  FAKE_STAGES,
  fakeMatches,
  storedMatch,
} from "../../tests/fake-matches";
import { FAKE_CATEGORIES, fakePairs } from "../../tests/fake-pairs";
import { PERMISSION_REASONS } from "../access/permissions";
import {
  CONFIRM_REPEAT_FIELD,
  deleteMatchPage,
  editMatchPage,
  MATCH_FAILURES,
  matchesList,
  matchesPage,
  matchesSummary,
  newMatchPage,
  readMatchFilters,
  resolveFilters,
  REFRESH_FIELD,
  REFRESH_VALUE,
  type MatchActions,
  type MatchFilterBar,
  type MatchesList,
  type MatchPageView,
} from "./tournament-matches";
import { tournamentPage, type PageResult, type Panel } from "./tournaments";

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};

const tournament = (
  overrides: Partial<TournamentAdminRecord> = {}
): TournamentAdminRecord => ({
  slug: "t",
  name: "Torneo",
  clubId: "regatas",
  clubName: "Regatas",
  status: "draft",
  scoring: { bestOf: 3, targets: [12, 12, 7] },
  hasResults: false,
  operatorIds: [],
  delayMinutes: null,
  notice: null,
  noticeUpdatedAt: null,
  ...overrides,
});

const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Op", email: "operador@example.com", role: "user" },
};

const ANA_BETO = { pairId: 10, name: "Ana Díaz / Beto Paz" };
const CARO_DANI = { pairId: 11, name: "Caro Sosa / Dani Gil" };

/** Two days: Saturday (Tercera, one with a result) and Sunday (Cuarta). */
const FIXTURE: MatchAdminEntry[] = [
  storedMatch(1, { scheduledAt: "2027-02-13T20:00" }),
  storedMatch(2, {
    scheduledAt: "2027-02-13T18:30",
    sideA: ANA_BETO,
    sideB: CARO_DANI,
    sets: [
      [12, 8],
      [12, 10],
    ],
  }),
  storedMatch(3, {
    categoryId: "cuarta",
    stageId: "semifinal",
    zone: null,
    scheduledAt: "2027-02-14T10:00",
  }),
];

function setup(
  matches: MatchAdminEntry[] = FIXTURE,
  record: TournamentAdminRecord = tournament()
) {
  const store = fakeMatches(matches);
  const pairs = fakePairs();
  const tournaments = {
    async get(slug: string) {
      return slug === record.slug ? record : undefined;
    },
  } as TournamentAdminRepository;
  const logs: string[] = [];
  const options = (request: Request, matchId?: string) => ({
    panel: admin,
    request,
    slug: "t",
    matchId,
    tournaments,
    clubs: { list: async () => [] },
    pairs: pairs.repository,
    matches: store.repository,
    today: "2027-02-10",
    // 12:00 in Mendoza on the same day: no match misses its result yet.
    now: new Date("2027-02-10T15:00:00Z"),
    log: (message: string) => logs.push(message),
  });
  return { store, pairs, options, logs };
}

const get = (path: string) => new Request(`${ORIGIN}${path}`);
const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const writes = (calls: string[]) =>
  calls.filter(call => /^(create|update|delete)/.test(call));

const ENABLED: MatchActions = {
  add: { state: "enabled" },
  result: { state: "enabled" },
};

const listOf = (filters: string, matches = FIXTURE, record = tournament()) =>
  matchesList(
    record,
    matches,
    FAKE_CATEGORIES,
    FAKE_STAGES,
    readMatchFilters(new URLSearchParams(filters)),
    ENABLED,
    "2027-02-10T12:00"
  );

/** The list at Mendoza's local time `now` (`YYYY-MM-DDTHH:MM`). */
const listAt = (
  filters: string,
  now: string,
  record = tournament(),
  matches = FIXTURE
) =>
  matchesList(
    record,
    matches,
    FAKE_CATEGORIES,
    FAKE_STAGES,
    readMatchFilters(new URLSearchParams(filters)),
    ENABLED,
    now
  );

function filterBar(list: MatchesList): MatchFilterBar {
  if (!list.filters) throw new Error("expected the filter bar");
  return list.filters;
}

function formOf(result: PageResult<MatchPageView>) {
  if (result.kind !== "render" || !("step" in result.view))
    throw new Error(`expected a match page, got ${JSON.stringify(result)}`);
  if (result.view.step !== "form") throw new Error("expected the form");
  return result.view;
}

/** The hidden fields of what a form saw of its match. */
const seenFields = (version: number, number: number, updatedAt = "") => ({
  seenVersion: String(version),
  seenUpdatedAt: updatedAt,
  seenNumber: String(number),
});

/** A new Tercera match in zone B; today is 2027-02-10 in these tests. */
const matchFields = (overrides: Record<string, string> = {}) => ({
  categoryId: "tercera",
  stageId: "grupo",
  zone: "B",
  scheduledAt: "2027-02-13T21:30",
  sideA: "",
  sideB: "",
  note: "",
  ...overrides,
});

describe("matchesSummary", () => {
  it("shows the total and how many have no result", () => {
    expect(matchesSummary("t", { total: 21, withoutResult: 5 })).toEqual({
      href: "/admin/torneos/t/partidos",
      countLabel: "21 · 5 sin resultado",
    });
    expect(matchesSummary("t", { total: 3, withoutResult: 0 }).countLabel).toBe(
      "3 · todos con resultado"
    );
    expect(matchesSummary("t", { total: 0, withoutResult: 0 }).countLabel).toBe(
      "sin partidos"
    );
  });
});

describe("the tournament screen (summary)", () => {
  it("shows the Partidos row from the counts only, reading no match", async () => {
    const { store, options } = setup();

    const result = await tournamentPage(options(get("/admin/torneos/t")));

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the screen");
    expect(result.view.matches).toEqual({
      href: "/admin/torneos/t/partidos",
      countLabel: "3 · 2 sin resultado",
    });
    expect(store.calls).toEqual(["counts t"]);
  });
});

describe("matchesList", () => {
  it("lists every match by day and time, grouped by day", () => {
    const list = listOf("");

    expect(
      list.groups.map(g => [g.heading, g.rows.map(r => [r.time, r.id])])
    ).toEqual([
      [
        "Sábado 13 de febrero",
        [
          ["18:30", 2],
          ["20:00", 1],
        ],
      ],
      ["Domingo 14 de febrero", [["10:00", 3]]],
    ]);
    expect(list.groups[0].rows[0]).toMatchObject({
      anchor: "partido-2",
      where: "Tercera · Zona A",
      category: "Tercera",
      stage: "Zona A",
      sides: [
        { name: "Ana Díaz / Beto Paz", outcome: "won" },
        { name: "Caro Sosa / Dani Gil", outcome: "lost" },
      ],
      result: "12-8, 12-10",
      edit: { kind: "link", href: "/admin/torneos/t/partidos/2/resultado" },
    });
    expect(list.groups[0].rows[1].sides.map(side => side.name)).toEqual([
      "A definir",
      "A definir",
    ]);
    expect(list.groups[1].rows[0]).toMatchObject({
      where: "Cuarta · Semifinal",
      stage: "Semifinal",
    });
  });

  it("offers a day strip with Todos and each day with matches, and the categories with matches; every day by default", () => {
    const list = listOf("");
    const bar = filterBar(list);

    expect(bar.strip.all).toEqual({
      href: "/admin/torneos/t/partidos",
      selected: true,
    });
    expect(
      bar.strip.days.map(d => [d.weekday, d.date, d.href, d.selected])
    ).toEqual([
      ["Sáb", "13/2", "/admin/torneos/t/partidos?dia=2027-02-13", false],
      ["Dom", "14/2", "/admin/torneos/t/partidos?dia=2027-02-14", false],
    ]);
    expect(
      bar.category.options.map(o => `${o.selected ? "*" : ""}${o.label}`)
    ).toEqual(["*Todas", "Tercera", "Cuarta"]);
    expect(bar.category.hidden).toEqual([]);
    expect(bar.clearHref).toBeUndefined();
    expect(list.groups.flatMap(g => g.rows.map(r => r.id))).toEqual([2, 1, 3]);
  });

  it("combines the day, Categoría and Falta resultado from the URL, and each link keeps the others", () => {
    const list = listAt(
      "dia=2027-02-13&categoria=tercera&falta=si",
      "2027-02-14T12:00"
    );
    const bar = filterBar(list);

    expect(list.groups.flatMap(g => g.rows.map(r => r.id))).toEqual([1]);
    expect(bar.strip.all.href).toBe(
      "/admin/torneos/t/partidos?categoria=tercera&falta=si"
    );
    expect(bar.strip.days.find(d => d.selected)?.day).toBe("2027-02-13");
    expect(bar.strip.days[1].href).toBe(
      "/admin/torneos/t/partidos?dia=2027-02-14&categoria=tercera&falta=si"
    );
    expect(bar.category.options.find(o => o.label === "Cuarta")?.href).toBe(
      "/admin/torneos/t/partidos?dia=2027-02-13&categoria=cuarta&falta=si"
    );
    expect(bar.category.options[0].href).toBe(
      "/admin/torneos/t/partidos?dia=2027-02-13&falta=si"
    );
    expect(bar.category.hidden).toEqual([
      { name: "dia", value: "2027-02-13" },
      { name: "falta", value: "si" },
    ]);
    expect(bar.missing).toEqual({
      label: "Falta resultado (1)",
      count: 1,
      href: "/admin/torneos/t/partidos?dia=2027-02-13&categoria=tercera",
      pressed: true,
    });
  });

  it("carries the filters on Agregar partido and on each card (to its result screen)", () => {
    const list = listAt("categoria=tercera&falta=si", "2027-02-14T12:00");

    expect(list.add).toEqual({
      kind: "link",
      href: "/admin/torneos/t/partidos/nuevo?categoria=tercera&falta=si",
    });
    expect(list.groups[0].rows[0].edit).toEqual({
      kind: "link",
      href: "/admin/torneos/t/partidos/1/resultado?categoria=tercera&falta=si",
    });
  });

  it("counts Falta resultado in the current day and category, and turns it on keeping them", () => {
    // Monday in Mendoza: Saturday 20:00 (Tercera) and Sunday 10:00 (Cuarta)
    // have no result and their day has passed; Saturday 18:30 has one.
    const now = "2027-02-15T00:00";

    expect(filterBar(listAt("", now)).missing).toEqual({
      label: "Falta resultado (2)",
      count: 2,
      href: "/admin/torneos/t/partidos?falta=si",
      pressed: false,
    });
    expect(filterBar(listAt("categoria=cuarta", now)).missing?.count).toBe(1);
    expect(filterBar(listAt("dia=2027-02-13", now)).missing).toMatchObject({
      count: 1,
      href: "/admin/torneos/t/partidos?dia=2027-02-13&falta=si",
    });
    expect(
      listAt("falta=si", now).groups.flatMap(g => g.rows.map(r => r.id))
    ).toEqual([1, 3]);
  });

  it("hides Falta resultado when no match in scope misses its result", () => {
    // Before the tournament: nothing is missing yet.
    expect(filterBar(listOf("")).missing).toBeUndefined();
    // Sunday: only Saturday's 20:00 match misses its result, none in Cuarta.
    expect(
      filterBar(listAt("categoria=cuarta", "2027-02-14T21:00")).missing
    ).toBeUndefined();
  });

  it("keeps Falta resultado visible while on, even at 0, so it can be turned off", () => {
    const list = listOf("categoria=tercera&falta=si");
    const bar = filterBar(list);

    expect(list.groups).toEqual([]);
    expect(bar.missing).toEqual({
      label: "Falta resultado (0)",
      count: 0,
      href: "/admin/torneos/t/partidos?categoria=tercera",
      pressed: true,
    });
    expect(list.clearHref).toBe("/admin/torneos/t/partidos");
  });

  it("paints a day red when any of its matches misses the result, whatever the category filter", () => {
    const list = listAt("categoria=cuarta", "2027-02-14T21:00");
    const [saturday, sunday] = filterBar(list).strip.days;

    expect(saturday).toMatchObject({
      missingResult: true,
      label: "Sábado 13/2, falta cargar resultados",
    });
    expect(sunday).toMatchObject({
      missingResult: false,
      label: "Domingo 14/2",
    });
  });

  it("opens on today when the tournament is in progress and has matches today", () => {
    const list = listAt(
      "",
      "2027-02-14T09:00",
      tournament({ status: "in_progress" })
    );
    const bar = filterBar(list);

    expect(list.groups.map(g => g.key)).toEqual(["2027-02-14"]);
    expect(bar.strip.all).toEqual({
      href: "/admin/torneos/t/partidos?dia=todos",
      selected: false,
    });
    expect(bar.strip.days[1]).toMatchObject({ selected: true, today: true });
    expect(list.add).toEqual({
      kind: "link",
      href: "/admin/torneos/t/partidos/nuevo?dia=2027-02-14",
    });
  });

  it("opens on every day when the tournament in progress has no match today", () => {
    const list = listAt(
      "",
      "2027-02-15T09:00",
      tournament({ status: "in_progress" })
    );

    expect(list.groups.map(g => g.key)).toEqual(["2027-02-13", "2027-02-14"]);
    expect(filterBar(list).strip.all).toEqual({
      href: "/admin/torneos/t/partidos",
      selected: true,
    });
  });

  it("opens on every day when the tournament is not in progress, even with matches today", () => {
    for (const status of ["draft", "finished"] as const) {
      const list = listAt("", "2027-02-14T09:00", tournament({ status }));
      expect(list.groups.map(g => g.key)).toEqual(["2027-02-13", "2027-02-14"]);
      expect(filterBar(list).strip.all.selected).toBe(true);
    }
  });

  it("shows every day under an explicit Todos, even when the default is today", () => {
    const list = listAt(
      "dia=todos",
      "2027-02-14T09:00",
      tournament({ status: "in_progress" })
    );
    const bar = filterBar(list);

    expect(list.groups.map(g => g.key)).toEqual(["2027-02-13", "2027-02-14"]);
    expect(bar.strip.all).toEqual({
      href: "/admin/torneos/t/partidos?dia=todos",
      selected: true,
    });
    expect(bar.strip.days.map(d => [d.selected, d.today])).toEqual([
      [false, false],
      [false, true],
    ]);
    expect(list.groups[0].rows[0].edit).toEqual({
      kind: "link",
      href: "/admin/torneos/t/partidos/2/resultado?dia=todos",
    });
  });

  it("clears Categoría and Falta resultado with Limpiar filtros, keeping the day", () => {
    const inProgress = tournament({ status: "in_progress" });
    const now = "2027-02-14T12:00";

    expect(
      filterBar(listAt("categoria=cuarta&falta=si", now, inProgress)).clearHref
    ).toBe("/admin/torneos/t/partidos?dia=2027-02-14");
    expect(
      filterBar(listAt("dia=todos&categoria=cuarta", now, inProgress)).clearHref
    ).toBe("/admin/torneos/t/partidos?dia=todos");
    expect(filterBar(listAt("dia=2027-02-13&falta=si", now)).clearHref).toBe(
      "/admin/torneos/t/partidos?dia=2027-02-13"
    );
    expect(filterBar(listAt("dia=2027-02-13", now)).clearHref).toBeUndefined();
  });

  it("finds nothing for filters with no match, with a link to clear them", () => {
    const list = listOf("dia=2027-02-14&categoria=tercera");

    expect(list.groups).toEqual([]);
    expect(list.clearHref).toBe("/admin/torneos/t/partidos?dia=2027-02-14");
    expect(filterBar(list).clearHref).toBe(list.clearHref);
  });

  it("means the same filters from the no-JS Categoría form as from each option's link", () => {
    const inProgress = tournament({ status: "in_progress" });
    const now = "2027-02-14T12:00";
    for (const start of ["", "dia=todos&falta=si", "dia=2027-02-13&falta=si"]) {
      const bar = filterBar(listAt(start, now, inProgress));
      for (const option of bar.category.options) {
        // What the GET form posts: the select (empty for "Todas") and the
        // hidden fields.
        const form = new URLSearchParams([
          ["categoria", option.id],
          ...bar.category.hidden.map(f => [f.name, f.value]),
        ]);
        const link = new URL(option.href, ORIGIN).searchParams;
        const resolved = (query: URLSearchParams) =>
          resolveFilters(inProgress, FIXTURE, readMatchFilters(query), now);

        expect(resolved(form)).toEqual(resolved(link));
        expect(listAt(form.toString(), now, inProgress).add).toEqual(
          listAt(link.toString(), now, inProgress).add
        );
      }
    }
  });

  it("ignores a malformed filter", () => {
    expect(
      readMatchFilters(
        new URLSearchParams("dia=2027-02-30&categoria=../x&falta=todo")
      )
    ).toEqual({});
  });

  it("reads the old Estado filter: Sin resultado turns Falta resultado on, Con resultado is ignored", () => {
    expect(
      readMatchFilters(new URLSearchParams("estado=sin-resultado"))
    ).toEqual({ missing: true });
    expect(
      readMatchFilters(new URLSearchParams("estado=con-resultado"))
    ).toEqual({});
    // Links built from an old URL use the new key.
    expect(listAt("estado=sin-resultado", "2027-02-14T12:00").add).toEqual({
      kind: "link",
      href: "/admin/torneos/t/partidos/nuevo?falta=si",
    });
  });

  it("ignores a day or category with no match in the tournament, showing Todos / Todas selected", () => {
    const list = listAt(
      "dia=2027-03-01&categoria=primera&falta=si",
      "2027-02-15T12:00"
    );
    const bar = filterBar(list);

    expect(list.groups.flatMap(g => g.rows.map(r => r.id))).toEqual([1, 3]);
    expect(bar.strip.all.selected).toBe(true);
    expect(bar.category.options[0]).toMatchObject({
      label: "Todas",
      selected: true,
    });
    expect(list.add).toEqual({
      kind: "link",
      href: "/admin/torneos/t/partidos/nuevo?falta=si",
    });
  });

  it("gives a finished tournament no Agregar partido and no Editar", () => {
    const list = listOf("", FIXTURE, tournament({ status: "finished" }));

    expect(list.add).toEqual({ kind: "none" });
    expect(list.groups.flatMap(g => g.rows.map(r => r.edit.kind))).toEqual([
      "none",
      "none",
      "none",
    ]);
  });

  it("puts matches without a date last, under Sin fecha", () => {
    const list = listOf("", [
      storedMatch(5, { scheduledAt: null }),
      storedMatch(6),
    ]);
    expect(list.groups.map(g => g.heading)).toEqual([
      "Sábado 13 de febrero",
      "Sin fecha",
    ]);
    expect(list.groups[1].rows[0].time).toBe("Sin hora");
  });

  it("shows matches without a date only under Todos, with no day chip", () => {
    const matches = [storedMatch(5, { scheduledAt: null }), storedMatch(6)];
    const inProgress = tournament({ status: "in_progress" });
    const ids = (list: MatchesList) =>
      list.groups.flatMap(g => g.rows.map(r => r.id));

    const all = listAt("", "2027-02-10T12:00", tournament(), matches);
    expect(filterBar(all).strip.days.map(d => d.day)).toEqual(["2027-02-13"]);
    expect(ids(all)).toEqual([6, 5]);
    expect(
      ids(listAt("dia=2027-02-13", "2027-02-10T12:00", tournament(), matches))
    ).toEqual([6]);
    // Opening on today leaves it out; Todos brings it back.
    expect(ids(listAt("", "2027-02-13T09:00", inProgress, matches))).toEqual([
      6,
    ]);
    expect(
      ids(listAt("dia=todos", "2027-02-13T09:00", inProgress, matches))
    ).toEqual([6, 5]);
  });
});

describe.each(["federation", "evento"] as const)(
  "Falta resultado in the list (%s)",
  kind => {
    /** What each part of the page says, on Saturday 13 at 23:00. */
    const shown = (matches: MatchAdminEntry[], filters = "") => {
      const list = listAt(
        filters,
        "2027-02-13T23:00",
        tournament({ status: "in_progress", kind }),
        matches
      );
      const bar = filterBar(list);
      const rows = list.groups.flatMap(g => g.rows);
      return {
        rows: rows.filter(r => r.missingResult).map(r => r.id),
        days: bar.strip.days.filter(d => d.missingResult).map(d => d.day),
        count: bar.missing?.count ?? 0,
        listed: rows.map(r => r.id),
      };
    };
    const at = (id: number, scheduledAt: string | null, categoryId?: string) =>
      storedMatch(id, { scheduledAt, ...(categoryId && { categoryId }) });
    const played = (
      id: number,
      scheduledAt: string | null,
      categoryId?: string
    ) =>
      ({
        ...at(id, scheduledAt, categoryId),
        sets: [[12, 3]],
      }) as MatchAdminEntry;

    it("marks nothing of today while no later match has a result, however late it is", () => {
      expect(
        shown([at(1, "2027-02-13T09:00"), at(2, "2027-02-13T10:00")])
      ).toEqual({ rows: [], days: [], count: 0, listed: [1, 2] });
    });

    it("marks a match once a later one has a result, in its category or another", () => {
      for (const category of ["tercera", "cuarta"])
        expect(
          shown([
            at(1, "2027-02-13T09:00", "tercera"),
            played(2, "2027-02-13T10:00", category),
          ])
        ).toEqual({
          rows: [1],
          days: ["2027-02-13"],
          count: 1,
          listed: [1, 2],
        });
    });

    it("sees the later result even when the filters leave it out", () => {
      const matches = [
        at(1, "2027-02-13T09:00", "tercera"),
        played(2, "2027-02-14T10:00", "cuarta"),
      ];

      expect(
        shown(matches, "dia=2027-02-13&categoria=tercera&falta=si")
      ).toEqual({ rows: [1], days: ["2027-02-13"], count: 1, listed: [1] });
    });

    it("agrees across cards, day chips and count with two forgotten matches, a past day and an undated one", () => {
      const matches = [
        at(1, "2027-02-12T09:00"),
        at(2, "2027-02-13T09:00"),
        at(3, "2027-02-13T10:00"),
        played(4, "2027-02-13T11:00"),
        at(5, "2027-02-13T12:00"),
        at(6, null),
      ];
      const forgotten = {
        rows: [1, 2, 3],
        days: ["2027-02-12", "2027-02-13"],
        count: 3,
      };

      expect(shown(matches, "dia=todos")).toEqual({
        ...forgotten,
        listed: [1, 2, 3, 4, 5, 6],
      });
      expect(shown(matches, "dia=todos&falta=si")).toEqual({
        ...forgotten,
        listed: [1, 2, 3],
      });
    });
  }
);

describe("matchesPage", () => {
  it("reads the matches once, with the categories and stages for their names", async () => {
    const { store, pairs, options } = setup();

    const result = await matchesPage(
      options(get("/admin/torneos/t/partidos?partido=guardado"))
    );

    expect(result).toMatchObject({ kind: "render", status: 200 });
    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the list");
    expect(result.view.notice).toBe("saved");
    expect(result.view.list.total).toBe(3);
    expect(store.calls).toEqual(["list t", "stages"]);
    expect(pairs.calls).toEqual(["categories"]);
  });

  it("flags Falta resultado once the day has passed in Mendoza, not in UTC, with no extra read", async () => {
    const flagged = async (now: string) => {
      const { store, options } = setup();
      const result = await matchesPage({
        ...options(get("/admin/torneos/t/partidos")),
        now: new Date(now),
      });
      if (result.kind !== "render" || "failure" in result.view)
        throw new Error("expected the list");
      expect(store.calls).toEqual(["list t", "stages"]);
      return result.view.list.groups.flatMap(g =>
        g.rows.map(r => [r.id, r.missingResult])
      );
    };

    // 23:59 on Saturday in Mendoza, though UTC is already Sunday: the 20:00
    // match has no result, but it may just be running late.
    expect(await flagged("2027-02-14T02:59:00Z")).toEqual([
      [2, false],
      [1, false],
      [3, false],
    ]);
    // 00:00 on Sunday in Mendoza.
    expect(await flagged("2027-02-14T03:00:00Z")).toEqual([
      [2, false],
      [1, true],
      [3, false],
    ]);
  });

  it("says why a saved match shows without some filters", async () => {
    const { options } = setup();

    const result = await matchesPage(
      options(
        get(
          "/admin/torneos/t/partidos?partido=guardado&fuera=dia%2Ccategoria&cual=3"
        )
      )
    );

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the list");
    expect(result.view.moved).toEqual([
      "El partido pasó al domingo 14 de febrero.",
      "Se guardó en Cuarta.",
      "Para mostrártelo, se quitaron esos filtros.",
    ]);
  });

  it("says why a saved match shows without Falta resultado", async () => {
    const { options } = setup();
    const moved = async (id: number, now: string) => {
      const result = await matchesPage({
        ...options(
          get(
            `/admin/torneos/t/partidos?dia=todos&partido=guardado&fuera=falta&cual=${id}`
          )
        ),
        now: new Date(now),
      });
      if (result.kind !== "render" || "failure" in result.view)
        throw new Error("expected the list");
      return result.view.moved;
    };

    expect(await moved(3, "2027-02-13T23:30:00Z")).toEqual([
      "Por ahora, el partido no aparece en «Falta resultado».",
      "Para mostrártelo, se quitó ese filtro.",
    ]);
    expect(await moved(2, "2027-02-13T23:30:00Z")).toEqual([
      "El partido ya tiene resultado.",
      "Para mostrártelo, se quitó ese filtro.",
    ]);
  });

  it("turns the default day over at midnight in Mendoza, not in UTC", async () => {
    const opened = async (now: string, matches = FIXTURE) => {
      const { options } = setup(matches, tournament({ status: "in_progress" }));
      const result = await matchesPage({
        ...options(get("/admin/torneos/t/partidos")),
        now: new Date(now),
      });
      if (result.kind !== "render" || "failure" in result.view)
        throw new Error("expected the list");
      return result.view.list;
    };

    // 23:59 on Saturday in Mendoza, though UTC is already Sunday.
    const before = await opened("2027-02-14T02:59:00Z");
    expect(before.groups.map(g => g.key)).toEqual(["2027-02-13"]);
    expect(before.filters?.strip.days[0].selected).toBe(true);

    // 00:00 on Sunday in Mendoza.
    const after = await opened("2027-02-14T03:00:00Z");
    expect(after.groups.map(g => g.key)).toEqual(["2027-02-14"]);

    // Sunday with no match: every day.
    const saturdayOnly = FIXTURE.filter(m => m.id !== 3);
    const none = await opened("2027-02-14T03:00:00Z", saturdayOnly);
    expect(none.filters?.strip.all.selected).toBe(true);
    expect(none.filters?.strip.days.every(d => !d.selected)).toBe(true);
  });

  it("opens on today in a tournament in progress, from the same one read", async () => {
    const { store, pairs, options } = setup(
      FIXTURE,
      tournament({ status: "in_progress" })
    );

    // Sunday 09:00 in Mendoza.
    const result = await matchesPage({
      ...options(get("/admin/torneos/t/partidos")),
      now: new Date("2027-02-14T12:00:00Z"),
    });

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the list");
    expect(result.view.list.groups.map(g => g.key)).toEqual(["2027-02-14"]);
    expect(result.view.list.filters?.strip.days[1].selected).toBe(true);
    expect(result.view.list.filters?.strip.days[0].missingResult).toBe(true);
    expect(store.calls).toEqual(["list t", "stages"]);
    expect(pairs.calls).toEqual(["categories"]);
  });

  it("shows the admin a finished tournament's note once at the top, with no lock (issue 30)", async () => {
    const { options } = setup(FIXTURE, tournament({ status: "finished" }));

    const result = await matchesPage(options(get("/admin/torneos/t/partidos")));

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the list");
    expect(result.view.lockNotice).toBeUndefined();
    expect(result.view.finishedNote).toBe(
      PERMISSION_REASONS.finishedCorrections
    );
  });

  it("answers 503 with a way to retry when the matches cannot be read", async () => {
    const { store, options, logs } = setup();
    store.state.fails = true;

    await expect(
      matchesPage(options(get("/admin/torneos/t/partidos")))
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
    expect(logs.join("")).not.toContain("network");
  });

  it("answers 404 for an unknown tournament", async () => {
    const { options } = setup();
    await expect(
      matchesPage({ ...options(get("/admin/torneos/x/partidos")), slug: "x" })
    ).resolves.toEqual({ kind: "not-found" });
  });
});

describe("newMatchPage", () => {
  const NEW = "/admin/torneos/t/partidos/nuevo";

  it("opens one screen with the filtered category and day (time still to choose), and no number", async () => {
    const { options } = setup();

    const view = formOf(
      await newMatchPage(
        options(get(`${NEW}?dia=2027-02-14&categoria=tercera`))
      )
    );

    expect(view.mode).toBe("new");
    expect(view.values).toEqual({
      categoryId: "tercera",
      stageId: "",
      zone: "",
      scheduledAt: "2027-02-14T00:00",
      sideA: "",
      sideB: "",
      note: "",
    });
    expect(view.values).not.toHaveProperty("number");
    expect(view.dayFromFilter).toBe(true);
    expect(view.categories.map(c => c.value)).toEqual(
      FAKE_CATEGORIES.map(c => c.id)
    );
    expect(view.zones).toEqual([
      { value: "A", label: "Zona A" },
      { value: "B", label: "Zona B" },
    ]);
    // No stage yet: no zone field, and the category's pairs show.
    expect(view.showZone).toBe(false);
    expect(view.showSides).toBe(true);
    expect(view.sides.map(s => s.value)).toEqual(["", "10", "11", "12"]);
    expect(view.catalog.categories.tercera.zones).toEqual(["A", "B"]);
    expect(view.catalog.categories.cuarta).toEqual({
      name: "Cuarta",
      pairsHref: "/admin/torneos/t/cuarta",
      zones: [],
      pairs: [{ value: "20", label: "Eva Ruiz / Ana Díaz", zone: null }],
    });
    expect(view.back).toBe(
      "/admin/torneos/t/partidos?dia=2027-02-14&categoria=tercera"
    );
  });

  it("opens with no category chosen when no category filter is on, and no date without a day filter", async () => {
    const { options } = setup();

    const view = formOf(
      await newMatchPage(options(get(`${NEW}?estado=sin-resultado`)))
    );

    expect(view.values).toMatchObject({ categoryId: "", scheduledAt: "" });
    expect(view.dayFromFilter).toBeUndefined();
    expect(view.sides).toEqual([{ value: "", label: "A definir" }]);
    expect(view.showZone).toBe(false);
  });

  it("refreshes the form for another category on «Cambiar categoría», clearing a pair of the old one and writing nothing", async () => {
    const { store, options } = setup();

    const result = await newMatchPage(
      options(
        post(NEW, {
          ...matchFields({ categoryId: "cuarta", sideA: "10" }),
          [REFRESH_FIELD]: REFRESH_VALUE,
        })
      )
    );

    expect(result).toMatchObject({ kind: "render", status: 200 });
    const view = formOf(result);
    expect(view.errors).toEqual([]);
    expect(view.showZone).toBe(false);
    expect(view.zones).toEqual([]);
    expect(view.values).toMatchObject({ sideA: "", zone: "" });
    expect(view.sides.map(s => s.value)).toEqual(["", "20"]);
    expect(writes(store.calls)).toEqual([]);
  });

  it("offers only the pairs of the chosen zone for a group match, and hides the zone for another stage", async () => {
    const { options } = setup();
    const refresh = async (fields: Record<string, string>) =>
      formOf(
        await newMatchPage(
          options(
            post(NEW, {
              ...matchFields(fields),
              [REFRESH_FIELD]: REFRESH_VALUE,
            })
          )
        )
      );

    expect((await refresh({ zone: "A" })).sides.map(s => s.value)).toEqual([
      "",
      "10",
      "11",
    ]);
    const other = await refresh({ stageId: "semifinal", zone: "A" });
    expect(other.showZone).toBe(false);
    expect(other.sides.map(s => s.value)).toEqual(["", "10", "11", "12"]);
  });

  it("creates a match with the next number and goes back to the filtered list at it", async () => {
    const { store, options } = setup();

    const result = await newMatchPage(
      options(post(`${NEW}?categoria=tercera`, matchFields()))
    );

    expect(result).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?categoria=tercera&partido=agregado#partido-4",
    });
    expect(store.rows.at(-1)).toMatchObject({
      number: 4,
      zone: "B",
      scheduledAt: "2027-02-13T21:30",
      sideA: null,
      sideB: null,
      version: 1,
    });
    expect(store.written).toEqual([{ id: 4, updatedBy: "u1" }]);
  });

  it("stores no zone for a match that is not of the group stage", async () => {
    const { store, options } = setup();

    await newMatchPage(
      options(post(NEW, matchFields({ stageId: "semifinal", zone: "B" })))
    );

    expect(store.rows.at(-1)).toMatchObject({
      stageId: "semifinal",
      zone: null,
    });
  });

  it("drops the filters a new match falls outside of", async () => {
    const { options } = setup();
    const path = `${NEW}?dia=2027-02-14&categoria=tercera&falta=si`;

    const result = await newMatchPage(
      options(post(path, matchFields({ scheduledAt: "2027-02-13T21:30" })))
    );

    expect(result).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=todos&categoria=tercera&partido=agregado&fuera=dia%2Cfalta&cual=4#partido-4",
    });
  });

  it("keeps Falta resultado for a new match before one with a result", async () => {
    const { options } = setup();

    // Match 2, on Saturday at 18:30, has a result.
    const result = await newMatchPage(
      options(
        post(
          `${NEW}?falta=si`,
          matchFields({ scheduledAt: "2027-02-13T17:00" })
        )
      )
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/partidos?falta=si&partido=agregado#partido-4",
    });
  });

  it("asks for the time when the filter's day is saved untouched at 00:00", async () => {
    const { store, options } = setup();
    const path = `${NEW}?dia=2027-02-14`;

    const result = await newMatchPage(
      options(post(path, matchFields({ scheduledAt: "2027-02-14T00:00" })))
    );

    expect(result).toMatchObject({ kind: "render", status: 422 });
    expect(formOf(result).errors).toEqual([
      { field: "scheduledAt", message: MATCH_MESSAGES.timeRequired },
    ]);
    expect(writes(store.calls)).toEqual([]);
    await expect(
      newMatchPage(
        options(post(path, matchFields({ scheduledAt: "2027-02-14T09:00" })))
      )
    ).resolves.toMatchObject({ kind: "redirect" });
  });

  it.each([
    [
      "a side from another category",
      { sideA: "20" },
      "sideA",
      MATCH_MESSAGES.sideWrongCategory("Tercera"),
    ],
    [
      "a side from another zone",
      { sideA: "10" },
      "sideA",
      MATCH_MESSAGES.sideWrongZone("B"),
    ],
    [
      "the same pair on both sides",
      { zone: "A", sideA: "10", sideB: "10" },
      "sideB",
      MATCH_MESSAGES.sameSides,
    ],
    [
      "a group match with no zone",
      { zone: "" },
      "zone",
      MATCH_MESSAGES.zoneRequired,
    ],
    [
      "a zone the category does not have",
      { zone: "C" },
      "zone",
      MATCH_MESSAGES.zoneUnknown("Tercera"),
    ],
    [
      "a group match in a category without zones",
      { categoryId: "cuarta", zone: "" },
      "stageId",
      MATCH_MESSAGES.groupWithoutZones("Cuarta"),
    ],
    [
      "an impossible date",
      { scheduledAt: "2027-02-30T10:00" },
      "scheduledAt",
      MATCH_MESSAGES.scheduledAtInvalid,
    ],
    [
      "a past day",
      { scheduledAt: "2027-02-09T21:30" },
      "scheduledAt",
      MATCH_MESSAGES.scheduledAtPast,
    ],
  ] as const)(
    "refuses %s next to its field, keeping what was typed, and writes nothing",
    async (_name, overrides, field, message) => {
      const { store, options } = setup();
      const fields = matchFields(overrides);

      const result = await newMatchPage(options(post(NEW, fields)));

      expect(result).toMatchObject({ kind: "render", status: 422 });
      const view = formOf(result);
      expect(view.errors).toEqual([{ field, message }]);
      expect(view.values).toEqual(fields);
      expect(writes(store.calls)).toEqual([]);
    }
  );

  describe("the fields step by step", () => {
    const refresh = async (
      options: ReturnType<typeof setup>["options"],
      fields: Record<string, string>
    ) =>
      formOf(
        await newMatchPage(
          options(
            post(NEW, {
              ...matchFields(fields),
              [REFRESH_FIELD]: REFRESH_VALUE,
            })
          )
        )
      );

    it("shows only Categoría, Etapa and Día y hora until a category is chosen", async () => {
      const { options } = setup();

      const view = formOf(await newMatchPage(options(get(NEW))));

      expect(view).toMatchObject({ showZone: false, showSides: false });
      expect(view.zonesHref).toBeUndefined();
    });

    it("shows the pairs once a category of another stage is chosen", async () => {
      const { options } = setup();

      const view = await refresh(options, { stageId: "semifinal", zone: "" });

      expect(view).toMatchObject({ showZone: false, showSides: true });
    });

    it("shows the zone first for a group match, and the pairs only once a zone is chosen", async () => {
      const { options } = setup();

      expect(await refresh(options, { zone: "" })).toMatchObject({
        showZone: true,
        showSides: false,
      });
      const zoned = await refresh(options, { zone: "A" });
      expect(zoned).toMatchObject({ showZone: true, showSides: true });
      expect(zoned.sides.map(s => s.value)).toEqual(["", "10", "11"]);
    });

    it("shows the zone A notice, and no zone or pairs, for a group match of a category without zones", async () => {
      const { options } = setup();

      const view = await refresh(options, { categoryId: "cuarta", zone: "" });

      expect(view).toMatchObject({ showZone: false, showSides: false });
      expect(view.zonesHref).toEqual({
        href: "/admin/torneos/t/cuarta",
        categoryName: "Cuarta",
      });
    });

    it("clears the pairs on a zone change, even a pair of the new zone, as the script does", async () => {
      const { options } = setup();
      const drawn = { shownCategoryId: "tercera" };

      // Drawn for a semifinal (no zone) with pair 10; now Grupo, zone A.
      const zoned = await refresh(options, {
        ...drawn,
        shownZone: "",
        zone: "A",
        sideA: "10",
      });
      expect(zoned.values).toMatchObject({ zone: "A", sideA: "" });
      expect(zoned.shown).toEqual({ categoryId: "tercera", zone: "A" });

      // Drawn for zone A with pair 10; now a semifinal: the pair still fits.
      const staged = await refresh(options, {
        ...drawn,
        shownZone: "A",
        stageId: "semifinal",
        sideA: "10",
      });
      expect(staged.values).toMatchObject({ zone: "", sideA: "10" });
    });

    it("clears a pair of another zone when the zone changes", async () => {
      const { options } = setup();

      const view = await refresh(options, { zone: "B", sideA: "10" });

      expect(view.values.sideA).toBe("");
      expect(view.sides.map(s => s.value)).toEqual(["", "12"]);
    });
  });

  describe("two matches at the same time", () => {
    it("refuses a new match at the time of another match of any category, naming it, and writes nothing", async () => {
      const { store, options } = setup();

      const result = await newMatchPage(
        options(
          post(
            NEW,
            matchFields({
              categoryId: "cuarta",
              stageId: "semifinal",
              zone: "",
              scheduledAt: "2027-02-13T18:30",
            })
          )
        )
      );

      expect(result).toMatchObject({ kind: "render", status: 422 });
      expect(formOf(result).errors).toEqual([
        {
          field: "scheduledAt",
          message:
            "Ya hay un partido a esa hora: Tercera · Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil. Elegí otro horario.",
        },
      ]);
      expect(writes(store.calls)).toEqual([]);
    });

    it("names the match another user saved at that time meanwhile, when the store refuses the write", async () => {
      const { store, options } = setup();
      store.state.meanwhile = storedMatch(9, {
        categoryId: "cuarta",
        stageId: "final",
        zone: null,
        scheduledAt: "2027-02-13T21:30",
      });

      const result = await newMatchPage(options(post(NEW, matchFields())));

      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(formOf(result)).toMatchObject({
        failure: undefined,
        errors: [
          {
            field: "scheduledAt",
            message: MATCH_MESSAGES.sameTime("Cuarta · A definir vs A definir"),
          },
        ],
      });
      expect(store.rows.map(row => row.id)).toEqual([1, 2, 3, 9]);
    });

    it("names the lowest-id match when two are at that time", async () => {
      const { options } = setup([
        storedMatch(5, { categoryId: "cuarta", stageId: "final", zone: null }),
        ...FIXTURE,
      ]);

      const view = formOf(
        await newMatchPage(
          options(post(NEW, matchFields({ scheduledAt: "2027-02-13T18:30" })))
        )
      );

      expect(view.errors[0].message).toBe(
        MATCH_MESSAGES.sameTime(
          "Tercera · Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil"
        )
      );
    });

    it("reads no more than the page already reads", async () => {
      const { store, options } = setup();

      await newMatchPage(
        options(post(NEW, matchFields({ scheduledAt: "2027-02-13T20:00" })))
      );

      expect(store.calls.filter(call => call.startsWith("list"))).toEqual([
        "list t",
      ]);
    });
  });

  it("links a group match in a category without zones to that category's pairs", async () => {
    const { options } = setup();

    const view = formOf(
      await newMatchPage(
        options(post(NEW, matchFields({ categoryId: "cuarta", zone: "" })))
      )
    );

    expect(view.errors).toEqual([
      {
        field: "stageId",
        message:
          "Las parejas de Cuarta no tienen zona. Si juegan en un solo grupo, poneles la zona A en Parejas; si no, elegí otra etapa.",
      },
    ]);
    expect(view.zonesHref).toEqual({
      href: "/admin/torneos/t/cuarta",
      categoryName: "Cuarta",
    });
    expect(
      formOf(
        await newMatchPage(
          options(
            post(NEW, {
              ...matchFields(),
              [REFRESH_FIELD]: REFRESH_VALUE,
            })
          )
        )
      ).zonesHref
    ).toBeUndefined();
  });

  it("accepts today, at any hour, in Mendoza", async () => {
    const { options } = setup();

    await expect(
      newMatchPage(
        options(post(NEW, matchFields({ scheduledAt: "2027-02-10T08:00" })))
      )
    ).resolves.toMatchObject({ kind: "redirect" });
  });

  it("names a chosen pair of another category in the side select, next to its error", async () => {
    const { options } = setup();

    const view = formOf(
      await newMatchPage(options(post(NEW, matchFields({ sideA: "20" }))))
    );

    expect(view.sides).toContainEqual({
      value: "20",
      label: "Eva Ruiz / Ana Díaz (Cuarta)",
    });
  });

  describe("the same pairing twice", () => {
    // Match 2 is Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil, Tercera, Grupo A.
    const repeated = (overrides: Record<string, string> = {}) =>
      matchFields({ zone: "A", sideA: "11", sideB: "10", ...overrides });

    it("asks to confirm first, in either order, writing nothing", async () => {
      const { store, options } = setup();

      const result = await newMatchPage(options(post(NEW, repeated())));

      expect(result).toMatchObject({ kind: "render", status: 409 });
      const view = formOf(result);
      expect(view.confirmRepeat).toEqual({
        matchId: 2,
        warning:
          "Ya hay un Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil en Grupo A. ¿Lo agregás igual?",
      });
      expect(view.values).toEqual(repeated());
      expect(view.errors).toEqual([]);
      expect(writes(store.calls)).toEqual([]);
    });

    it("adds it once confirmed", async () => {
      const { store, options } = setup();

      const result = await newMatchPage(
        options(post(NEW, { ...repeated(), [CONFIRM_REPEAT_FIELD]: "2" }))
      );

      expect(result).toMatchObject({ kind: "redirect" });
      expect(store.rows).toHaveLength(4);
    });

    it("asks again when the confirmation was for another match", async () => {
      const { options } = setup();

      const result = await newMatchPage(
        options(post(NEW, { ...repeated(), [CONFIRM_REPEAT_FIELD]: "1" }))
      );

      expect(formOf(result).confirmRepeat?.matchId).toBe(2);
    });

    it("asks nothing in another stage, or with a side a definir", async () => {
      const cases: Record<string, string>[] = [
        { stageId: "semifinal", zone: "" },
        { sideB: "" },
      ];
      for (const overrides of cases) {
        const { options } = setup();
        await expect(
          newMatchPage(options(post(NEW, repeated(overrides))))
        ).resolves.toMatchObject({ kind: "redirect" });
      }
    });
  });

  it("shows the plain message when a pair changed category meanwhile", async () => {
    const { store, options } = setup();
    store.state.answer = "conflict";
    // Pair 12 moved to Cuarta after the form's read.
    const read = store.repository.pairOptions;
    let reads = 0;
    store.repository.pairOptions = async slug => {
      const moved = reads++ > 0;
      return (await read(slug)).map(pair =>
        moved && pair.id === 12 ? { ...pair, categoryId: "cuarta" } : pair
      );
    };

    const result = await newMatchPage(
      options(post(NEW, matchFields({ sideA: "12" })))
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    // Zone B had only that pair, so it is gone from Tercera too.
    expect(formOf(result).errors).toEqual([
      { field: "zone", message: MATCH_MESSAGES.zoneUnknown("Tercera") },
      { field: "sideA", message: MATCH_MESSAGES.sideWrongCategory("Tercera") },
    ]);
  });

  it("shows the generic message for a store refusal the checks cannot name", async () => {
    const { store, options } = setup();
    store.state.answer = "conflict";

    const view = formOf(await newMatchPage(options(post(NEW, matchFields()))));
    expect(view.errors).toEqual([]);
    expect(view.failure).toBe("conflict");
  });

  it("keeps the form after a lost connection on save, logging no detail", async () => {
    const { store, options, logs } = setup();
    store.repository.create = async () => {
      throw new Error("D1_ERROR: network connection lost");
    };

    const result = await newMatchPage(options(post(NEW, matchFields())));

    expect(result).toMatchObject({ kind: "render", status: 503 });
    expect(formOf(result)).toMatchObject({
      failure: "save",
      values: matchFields(),
    });
    expect(logs).toEqual(["Tournaments admin: add match failed (Error)."]);
  });

  it("says the tournament changed when it finished between the check and the write", async () => {
    const { store, options } = setup();
    store.state.answer = "not-editable";

    const view = formOf(await newMatchPage(options(post(NEW, matchFields()))));
    expect(view.failure).toBe("changed");
  });

  it("refuses a finished tournament with its reason, reading no match", async () => {
    const { store, options } = setup(
      FIXTURE,
      tournament({ status: "finished" })
    );

    const result = await newMatchPage(options(post(NEW, matchFields())));

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: { refused: PERMISSION_REASONS.finishedNoNewMatch },
    });
    expect(store.calls).toEqual([]);
  });
});

describe("editMatchPage", () => {
  const PATH = "/admin/torneos/t/partidos/1?dia=2027-02-13";
  /** Match 1 as stored, posted back. */
  const match1 = (overrides: Record<string, string> = {}) => ({
    ...matchFields({ zone: "A", scheduledAt: "2027-02-13T20:00" }),
    ...seenFields(1, 1),
    ...overrides,
  });

  it("shows the stored match, its number outside the form, and a delete link that keeps the filters", async () => {
    const { options } = setup();

    const view = formOf(await editMatchPage(options(get(PATH), "1")));

    expect(view.values).toEqual({
      categoryId: "tercera",
      stageId: "grupo",
      zone: "A",
      scheduledAt: "2027-02-13T20:00",
      sideA: "",
      sideB: "",
      note: "",
    });
    expect(view.number).toBe(1);
    expect(view.seen).toEqual({ version: 1, updatedAt: "", number: 1 });
    expect(view.sides.map(s => s.value)).toEqual(["", "10", "11"]);
    expect(view.delete).toEqual({
      kind: "link",
      href: "/admin/torneos/t/partidos/1/borrar?dia=2027-02-13",
    });
    expect(view.back).toBe("/admin/torneos/t/partidos?dia=2027-02-13");
  });

  it("assigns a pair to each side later, bumping the version and recording who", async () => {
    const { store, options } = setup([
      storedMatch(1, { scheduledAt: "2027-02-13T20:00" }),
    ]);

    const result = await editMatchPage(
      options(post(PATH, match1({ sideA: "10", sideB: "11" })), "1")
    );

    expect(result).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=2027-02-13&partido=guardado#partido-1",
    });
    expect(store.calls).toContain("update t 1 at 1");
    expect(store.rows[0]).toMatchObject({
      number: 1,
      sideA: ANA_BETO,
      sideB: CARO_DANI,
      version: 2,
    });
    expect(store.written).toEqual([{ id: 1, updatedBy: "u1" }]);
  });

  it("moves a match to another day when its date changes, and the list reorders", async () => {
    const { store, options } = setup();

    await editMatchPage(
      options(post(PATH, match1({ scheduledAt: "2027-02-14T09:00" })), "1")
    );

    const list = listOf("", store.rows);
    expect(list.groups.map(g => [g.heading, g.rows.map(r => r.id)])).toEqual([
      ["Sábado 13 de febrero", [2]],
      ["Domingo 14 de febrero", [1, 3]],
    ]);
  });

  it("edits a past match's other fields, keeping its date, but refuses moving it to another past day", async () => {
    const past = storedMatch(1, { scheduledAt: "2027-02-01T20:00" });

    const kept = setup([past]);
    await expect(
      editMatchPage(
        kept.options(
          post(
            PATH,
            match1({ scheduledAt: "2027-02-01T20:00", note: "Cancha 3" })
          ),
          "1"
        )
      )
    ).resolves.toMatchObject({ kind: "redirect" });
    expect(kept.store.rows[0].note).toBe("Cancha 3");

    const moved = setup([past]);
    const result = await editMatchPage(
      moved.options(
        post(PATH, match1({ scheduledAt: "2027-02-02T20:00" })),
        "1"
      )
    );
    expect(formOf(result).errors).toEqual([
      { field: "scheduledAt", message: MATCH_MESSAGES.scheduledAtPast },
    ]);
    expect(writes(moved.store.calls)).toEqual([]);
  });

  it("turns the Día filter to Todos when the match moves to another day, keeping Falta resultado while still missing", async () => {
    const { options } = setup();
    const path = "/admin/torneos/t/partidos/1?dia=2027-02-13&falta=si";

    // Monday in Mendoza: Sunday has passed too, with no result.
    const result = await editMatchPage({
      ...options(post(path, match1({ scheduledAt: "2027-02-14T20:00" })), "1"),
      now: new Date("2027-02-15T15:00:00Z"),
    });

    expect(result).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=todos&falta=si&partido=guardado&fuera=dia&cual=1#partido-1",
    });
  });

  it("drops Falta resultado when the match moves after the last result", async () => {
    const path = "/admin/torneos/t/partidos/1?falta=si";
    // Saturday in Mendoza. Match 4, at 21:00, has a result, so match 1, at
    // 20:00, misses its own.
    const moveTo = async (scheduledAt: string) => {
      const { store, options } = setup([
        ...FIXTURE,
        storedMatch(4, { scheduledAt: "2027-02-13T21:00", sets: [[12, 3]] }),
      ]);
      const result = await editMatchPage({
        ...options(post(path, match1({ scheduledAt })), "1"),
        now: new Date("2027-02-13T15:00:00Z"),
      });
      expect(store.calls.filter(call => /^(list|facts)/.test(call))).toEqual([
        "list t",
      ]);
      return result;
    };

    expect(await moveTo("2027-02-13T22:00")).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?partido=guardado&fuera=falta&cual=1#partido-1",
    });
    // Still before it: still missing, so the filter stays.
    expect(await moveTo("2027-02-13T20:30")).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/partidos?falta=si&partido=guardado#partido-1",
    });
  });

  it("treats a missing dia that opened on today as today, and drops it to Todos when the saved match is on another day", async () => {
    const { options } = setup(FIXTURE, tournament({ status: "in_progress" }));
    // Sunday 12:00 in Mendoza: the list with no dia opened on Sunday.
    const now = new Date("2027-02-14T15:00:00Z");

    const edited = await editMatchPage({
      ...options(post("/admin/torneos/t/partidos/1", match1()), "1"),
      now,
    });
    expect(edited).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=todos&partido=guardado&fuera=dia&cual=1#partido-1",
    });

    const added = await newMatchPage({
      ...options(post("/admin/torneos/t/partidos/nuevo", matchFields())),
      now,
    });
    expect(added).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=todos&partido=agregado&fuera=dia&cual=4#partido-4",
    });
  });

  it("keeps today, spelled out, when the saved match is on today", async () => {
    const { options } = setup(FIXTURE, tournament({ status: "in_progress" }));

    const added = await newMatchPage({
      ...options(
        post(
          "/admin/torneos/t/partidos/nuevo",
          matchFields({ scheduledAt: "2027-02-14T21:30" })
        )
      ),
      now: new Date("2027-02-14T15:00:00Z"),
    });

    expect(added).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=2027-02-14&partido=agregado#partido-4",
    });
  });

  it("does not carry a stale day or category into the return, so no note claims a move", async () => {
    for (const query of ["dia=2027-02-20", "categoria=primera"]) {
      const { options } = setup();
      const result = await editMatchPage(
        options(post(`/admin/torneos/t/partidos/1?${query}`, match1()), "1")
      );
      expect(result).toEqual({
        kind: "redirect",
        location: "/admin/torneos/t/partidos?partido=guardado#partido-1",
      });
    }
  });

  it("maps an old Estado filter on the edit page to Falta resultado on the way back", async () => {
    const { options } = setup();
    const path =
      "/admin/torneos/t/partidos/1?dia=2027-02-13&estado=sin-resultado";

    const result = await editMatchPage({
      ...options(post(path, match1()), "1"),
      now: new Date("2027-02-14T15:00:00Z"),
    });

    expect(result).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=2027-02-13&falta=si&partido=guardado#partido-1",
    });
  });

  it("drops the Categoría filter when the match changes category", async () => {
    const { options } = setup();
    const path = "/admin/torneos/t/partidos/1?dia=2027-02-13&categoria=tercera";

    const result = await editMatchPage(
      options(
        post(
          path,
          match1({ categoryId: "cuarta", stageId: "semifinal", zone: "" })
        ),
        "1"
      )
    );

    expect(result).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=2027-02-13&partido=guardado&fuera=categoria&cual=1#partido-1",
    });
  });

  it("shows every field of the stored match from the start", async () => {
    const { options } = setup();

    const view = formOf(await editMatchPage(options(get(PATH), "1")));

    expect(view).toMatchObject({ showZone: true, showSides: true });
  });

  describe("two matches at the same time", () => {
    it("refuses moving a match to the time of another one", async () => {
      const { store, options } = setup();

      const result = await editMatchPage(
        options(post(PATH, match1({ scheduledAt: "2027-02-13T18:30" })), "1")
      );

      expect(result).toMatchObject({ kind: "render", status: 422 });
      expect(formOf(result).errors).toEqual([
        {
          field: "scheduledAt",
          message:
            "Ya hay un partido a esa hora: Tercera · Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil. Elegí otro horario.",
        },
      ]);
      expect(writes(store.calls)).toEqual([]);
    });

    it("names the match another user saved at the new time meanwhile, when the store refuses the edit", async () => {
      const { store, options } = setup();
      store.state.meanwhile = storedMatch(9, {
        scheduledAt: "2027-02-13T22:00",
      });

      const result = await editMatchPage(
        options(post(PATH, match1({ scheduledAt: "2027-02-13T22:00" })), "1")
      );

      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(formOf(result).errors).toEqual([
        {
          field: "scheduledAt",
          message: MATCH_MESSAGES.sameTime("Tercera · A definir vs A definir"),
        },
      ]);
      expect(store.rows[0].scheduledAt).toBe("2027-02-13T20:00");
    });

    it("saves other edits of a match that keeps its time, even if another match was stored at that time", async () => {
      const { options } = setup([
        ...FIXTURE,
        storedMatch(4, {
          categoryId: "cuarta",
          stageId: "final",
          zone: null,
          scheduledAt: "2027-02-13T20:00",
        }),
      ]);

      await expect(
        editMatchPage(options(post(PATH, match1({ note: "Cancha 2" })), "1"))
      ).resolves.toMatchObject({ kind: "redirect" });
    });
  });

  it("refreshes for another category without checking or writing, even from a stale form", async () => {
    const { store, options } = setup();

    const result = await editMatchPage(
      options(
        post(PATH, {
          ...match1({ categoryId: "cuarta" }),
          ...seenFields(0, 1),
          [REFRESH_FIELD]: REFRESH_VALUE,
        }),
        "1"
      )
    );

    expect(result).toMatchObject({ kind: "render", status: 200 });
    expect(formOf(result).sides.map(s => s.value)).toEqual(["", "20"]);
    expect(writes(store.calls)).toEqual([]);
  });

  describe("the same pairing twice", () => {
    it("asks to confirm when new sides repeat another match, then saves", async () => {
      const { store, options } = setup();
      const fields = match1({ sideA: "10", sideB: "11" });

      const result = await editMatchPage(options(post(PATH, fields), "1"));

      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(formOf(result).confirmRepeat).toEqual({
        matchId: 2,
        warning:
          "Ya hay un Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil en Grupo A. ¿Lo guardás igual?",
      });
      expect(writes(store.calls)).toEqual([]);

      await expect(
        editMatchPage(
          options(post(PATH, { ...fields, [CONFIRM_REPEAT_FIELD]: "2" }), "1")
        )
      ).resolves.toMatchObject({ kind: "redirect" });
      expect(store.rows[0]).toMatchObject({
        sideA: ANA_BETO,
        sideB: CARO_DANI,
      });
    });

    it("asks nothing when the sides stay as they are", async () => {
      const { options } = setup([
        ...FIXTURE,
        storedMatch(4, { sideA: ANA_BETO, sideB: CARO_DANI }),
      ]);

      await expect(
        editMatchPage(
          options(
            post("/admin/torneos/t/partidos/4", {
              ...matchFields({ zone: "A", scheduledAt: "2027-02-13T22:00" }),
              sideA: "10",
              sideB: "11",
              ...seenFields(1, 4),
            }),
            "4"
          )
        )
      ).resolves.toMatchObject({ kind: "redirect" });
    });
  });

  it("writes nothing when the match changed since the form was opened", async () => {
    const { store, options } = setup();

    const result = await editMatchPage(
      options(post(PATH, match1(seenFields(0, 1))), "1")
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(formOf(result).failure).toBe("changed");
    expect(writes(store.calls)).toEqual([]);
  });

  describe("a match with a result", () => {
    const path = "/admin/torneos/t/partidos/2";
    const saving = (overrides: Record<string, string>) =>
      post(path, {
        ...matchFields({ zone: "A", scheduledAt: "2027-02-13T18:30" }),
        sideA: "10",
        sideB: "11",
        ...seenFields(1, 2),
        ...overrides,
      });

    it("shows its category and sides fixed with the reason, and its delete disabled", async () => {
      const { options } = setup();

      const view = formOf(await editMatchPage(options(get(path), "2")));

      expect(view.result).toBe("12-8, 12-10");
      expect(view.locked).toEqual({
        reason: MATCH_MESSAGES.sidesLocked,
        categoryId: "tercera",
        categoryName: "Tercera",
        sideA: { value: "10", label: "Ana Díaz / Beto Paz" },
        sideB: { value: "11", label: "Caro Sosa / Dani Gil" },
      });
      expect(view.delete).toEqual({
        kind: "disabled",
        reason: PERMISSION_REASONS.matchHasResult,
      });
    });

    it("saves other edits with the same sides", async () => {
      const { store, options } = setup();

      const result = await editMatchPage(
        options(
          saving({ scheduledAt: "2027-02-13T21:00", note: "Cancha 3" }),
          "2"
        )
      );

      expect(result).toMatchObject({ kind: "redirect" });
      expect(store.rows[1]).toMatchObject({
        scheduledAt: "2027-02-13T21:00",
        note: "Cancha 3",
        sideA: ANA_BETO,
        sideB: CARO_DANI,
      });
    });

    it.each([
      ["swapped sides", { sideA: "11", sideB: "10" }, ["sideA", "sideB"]],
      ["a replaced side", { sideB: "" }, ["sideB"]],
      [
        "a category change",
        { categoryId: "cuarta", stageId: "semifinal", zone: "" },
        ["categoryId"],
      ],
    ] as const)(
      "refuses %s with the reason, and writes nothing",
      async (_name, overrides, fields) => {
        const { store, options } = setup();

        const result = await editMatchPage(options(saving(overrides), "2"));

        expect(result).toMatchObject({ kind: "render", status: 422 });
        const errors = formOf(result).errors;
        for (const field of fields)
          expect(errors).toContainEqual({
            field,
            message: MATCH_MESSAGES.sidesLocked,
          });
        expect(writes(store.calls)).toEqual([]);
        expect(store.rows[1]).toMatchObject({
          categoryId: "tercera",
          sideA: ANA_BETO,
          sideB: CARO_DANI,
        });
      }
    );
  });

  it("writes nothing from a form left open on a match whose id and number now belong to a new one", async () => {
    // The form saw match 4; it was deleted as the newest, and the next new
    // match got its id, its number and version 1 again: only `updated_at`
    // tells them apart.
    const { store, options } = setup([
      ...FIXTURE,
      storedMatch(4, { updatedAt: "2026-12-11T11:00:00.000Z" }),
    ]);

    const result = await editMatchPage(
      options(
        post("/admin/torneos/t/partidos/4", {
          ...matchFields(),
          ...seenFields(1, 4, "2026-12-11T10:00:00.000Z"),
        }),
        "4"
      )
    );
    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(formOf(result).failure).toBe("changed");
    expect(writes(store.calls)).toEqual([]);
    expect(MATCH_FAILURES.changed).toContain("No se guardó nada");
  });

  it("answers 404 for an unknown or malformed match id", async () => {
    const { options } = setup();
    for (const id of ["99", "x", "01"]) {
      await expect(
        editMatchPage(options(get(`/admin/torneos/t/partidos/${id}`), id))
      ).resolves.toEqual({ kind: "not-found" });
    }
  });
});

describe("deleteMatchPage", () => {
  it("shows the match's place, time and sides on the confirmation", async () => {
    const { options } = setup([
      storedMatch(1, {
        scheduledAt: "2027-02-13T20:00",
        sideA: ANA_BETO,
        sideB: null,
      }),
      // A later result: match 1 misses its own, which only the whole
      // tournament tells.
      storedMatch(2, { scheduledAt: "2027-02-13T21:00", sets: [[12, 3]] }),
    ]);

    const result = await deleteMatchPage(
      options(get("/admin/torneos/t/partidos/1/borrar"), "1")
    );

    if (result.kind !== "render" || !("match" in result.view))
      throw new Error("expected the confirmation");
    const { match } = result.view;
    expect(match).toMatchObject({
      where: "Tercera · Zona A",
      time: "20:00",
      missingResult: true,
    });
    expect(match.sides.map(side => side.name)).toEqual([
      "Ana Díaz / Beto Paz",
      "A definir",
    ]);
  });

  it("asks first, then deletes a match without a result and goes back to the filtered list", async () => {
    const { store, options } = setup();
    const path = "/admin/torneos/t/partidos/1/borrar?dia=2027-02-13&falta=si";

    const confirm = await deleteMatchPage(options(get(path), "1"));
    expect(confirm).toMatchObject({
      kind: "render",
      status: 200,
      view: {
        seen: { version: 1, updatedAt: "", number: 1 },
        cancel: "/admin/torneos/t/partidos/1?dia=2027-02-13&falta=si",
      },
    });
    expect(writes(store.calls)).toEqual([]);

    const result = await deleteMatchPage(
      options(post(path, seenFields(1, 1)), "1")
    );
    expect(result).toEqual({
      kind: "redirect",
      location:
        "/admin/torneos/t/partidos?dia=2027-02-13&falta=si&partido=borrado",
    });
    expect(store.rows.map(r => r.id)).toEqual([2, 3]);
  });

  it("refuses a match with a result, also on a direct POST, deleting nothing", async () => {
    const { store, options } = setup();
    const path = "/admin/torneos/t/partidos/2/borrar";

    for (const request of [get(path), post(path, seenFields(1, 2))]) {
      const result = await deleteMatchPage(options(request, "2"));
      expect(result).toMatchObject({
        kind: "render",
        status: 409,
        view: { refused: PERMISSION_REASONS.matchHasResult },
      });
    }
    expect(writes(store.calls)).toEqual([]);
    expect(store.rows).toHaveLength(3);
  });

  it("deletes nothing when the match changed since the confirmation", async () => {
    const { store, options } = setup();

    const result = await deleteMatchPage(
      options(post("/admin/torneos/t/partidos/1/borrar", seenFields(0, 1)), "1")
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: { failure: "notDeleted" },
    });
    expect(store.rows).toHaveLength(3);
    expect(MATCH_FAILURES.notDeleted).toContain("No se borró");
  });

  it("refuses deleting a match of a finished tournament that would still fail the finish checks", async () => {
    const { store, options } = setup(
      FIXTURE,
      tournament({ status: "finished" })
    );

    const result = await deleteMatchPage(
      options(post("/admin/torneos/t/partidos/1/borrar", seenFields(1, 1)), "1")
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: { finishProblems: expect.arrayContaining([expect.any(String)]) },
    });
    expect(writes(store.calls)).toEqual([]);
  });
});

describe("the match pages as an operator (issue 26)", () => {
  const NEW = "/admin/torneos/t/partidos/nuevo";
  const EDIT = "/admin/torneos/t/partidos/1";
  const DELETE = "/admin/torneos/t/partidos/1/borrar";
  const asOperator = <T extends object>(options: T) => ({
    ...options,
    panel: operator,
  });
  const assignedIn = (status: TournamentAdminRecord["status"]) =>
    tournament({ status, operatorIds: ["u2"] });

  it.each(["draft", "in_progress"] as const)(
    "lets an assigned operator create, edit and delete a match without a result in %s",
    async status => {
      const { store, options } = setup(FIXTURE, assignedIn(status));

      await expect(
        newMatchPage(asOperator(options(post(NEW, matchFields()))))
      ).resolves.toMatchObject({ kind: "redirect" });
      await expect(
        editMatchPage(
          asOperator(
            options(
              post(EDIT, {
                ...matchFields({ zone: "A", scheduledAt: "2027-02-13T20:00" }),
                ...seenFields(1, 1),
                note: "Cancha 2",
              }),
              "1"
            )
          )
        )
      ).resolves.toMatchObject({ kind: "redirect" });
      await expect(
        deleteMatchPage(
          asOperator(
            options(
              post("/admin/torneos/t/partidos/3/borrar", seenFields(1, 3)),
              "3"
            )
          )
        )
      ).resolves.toMatchObject({ kind: "redirect" });

      expect(writes(store.calls)).toEqual([
        "create t",
        expect.stringMatching(/^update t 1/),
        expect.stringMatching(/^delete t 3/),
      ]);
    }
  );

  it("never lets an assigned operator delete a match with a result", async () => {
    const { store, options } = setup(FIXTURE, assignedIn("draft"));

    const result = await deleteMatchPage(
      asOperator(
        options(
          post("/admin/torneos/t/partidos/2/borrar", seenFields(1, 2)),
          "2"
        )
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: { refused: PERMISSION_REASONS.matchHasResult },
    });
    expect(writes(store.calls)).toEqual([]);
  });

  it.each([
    ["not assigned to the tournament", tournament({ operatorIds: ["otro"] })],
    [
      "assigned to a finished tournament",
      tournament({ status: "finished", operatorIds: ["u2"] }),
    ],
  ])(
    "answers 403 on every match page to an operator %s, reading and writing nothing of the matches",
    async (_, record) => {
      const { store, pairs, options } = setup(FIXTURE, record);

      const answers = await Promise.all([
        matchesPage(asOperator(options(get("/admin/torneos/t/partidos")))),
        newMatchPage(asOperator(options(post(NEW, matchFields())))),
        editMatchPage(asOperator(options(post(EDIT, matchFields()), "1"))),
        deleteMatchPage(
          asOperator(options(post(DELETE, seenFields(1, 1)), "1"))
        ),
      ]);

      expect(answers).toEqual(Array(4).fill({ kind: "forbidden" }));
      expect(store.calls).toEqual([]);
      expect(pairs.calls).toEqual([]);
    }
  );
});
