import { describe, expect, it } from "vitest";

import type {
  MatchAdminEntry,
  PairAdminEntry,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import { fakeMatches, storedMatch } from "../../tests/fake-matches";
import { fakePairs, storedPair } from "../../tests/fake-pairs";
import {
  fakeTournaments,
  tournamentRecord,
  tournamentWrites,
} from "../../tests/fake-tournaments";
import { PERMISSION_REASONS } from "../access/permissions";
import {
  finishTournamentPage,
  LIFECYCLE_MESSAGES,
  returnToDraftPage,
  startTournamentPage,
} from "./tournament-lifecycle";
import type { Panel, TournamentPageOptions } from "./tournaments";

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: {
    id: "u2",
    name: "Operador",
    email: "operador@example.com",
    role: "user",
  },
};

const ANA_BETO = { pairId: 10, name: "Ana Díaz / Beto Paz" };
const CARO_DANI = { pairId: 11, name: "Caro Sosa / Dani Gil" };
const PAIRS = [
  storedPair(10, "ana-diaz", "beto-paz"),
  storedPair(11, "caro-sosa", "dani-gil"),
];
/** A group match and the final of Tercera, both played. */
const PLAYED: MatchAdminEntry[] = [
  storedMatch(1, {
    sideA: ANA_BETO,
    sideB: CARO_DANI,
    sets: [
      [12, 3],
      [12, 4],
    ],
  }),
  storedMatch(2, {
    stageId: "final",
    zone: null,
    scheduledAt: "2027-02-14T20:00",
    sideA: ANA_BETO,
    sideB: CARO_DANI,
    sets: [
      [12, 10],
      [12, 8],
    ],
  }),
];

function setup(
  tournaments: TournamentAdminRecord[],
  fixture: { pairs?: PairAdminEntry[]; matches?: MatchAdminEntry[] } = {}
) {
  const db = fakeTournaments(tournaments);
  const pairs = fakePairs(fixture.pairs);
  const matches = fakeMatches(fixture.matches);
  const logs: string[] = [];
  const options = (
    method: "GET" | "POST",
    overrides: Partial<TournamentPageOptions> = {}
  ): TournamentPageOptions => ({
    panel: admin,
    request: new Request(`${ORIGIN}/admin/torneos/t/accion`, { method }),
    slug: "t",
    tournaments: db.repository,
    clubs: { list: async () => [] },
    pairs: pairs.repository,
    matches: matches.repository,
    log: message => logs.push(message),
    ...overrides,
  });
  return { db, pairs, matches, options, logs };
}

const draft = tournamentRecord("t");
const inProgress = tournamentRecord("t", { status: "in_progress" });
const finished = tournamentRecord("t", { status: "finished" });

describe("startTournamentPage", () => {
  it("shows what will happen and asks to confirm, writing nothing", async () => {
    const { db, options } = setup([draft], { pairs: PAIRS, matches: PLAYED });

    const result = await startTournamentPage(options("GET"));

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: { step: "confirm", transition: "start" },
    });
    expect(tournamentWrites(db.calls)).toEqual([]);
  });

  it("starts a draft with pairs and matches and goes back to its screen", async () => {
    const { db, options } = setup([draft], { pairs: PAIRS, matches: PLAYED });

    const result = await startTournamentPage(options("POST"));

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?empezado=1",
    });
    expect(db.rows.get("t")?.status).toBe("in_progress");
  });

  it.each([
    ["no pairs", {}, PERMISSION_REASONS.noPairs],
    ["no matches", { pairs: PAIRS }, PERMISSION_REASONS.noMatches],
  ])(
    "refuses a direct POST on a draft with %s, writing nothing",
    async (_, fixture, reason) => {
      const { db, options } = setup([draft], fixture);

      const result = await startTournamentPage(options("POST"));

      expect(result).toMatchObject({
        status: 409,
        view: { step: "refused", reason },
      });
      expect(tournamentWrites(db.calls)).toEqual([]);
    }
  );

  it("refuses while another tournament is in progress, naming it", async () => {
    const other = tournamentRecord("otro", {
      name: "Apertura · Regatas",
      status: "in_progress",
    });
    const { db, options } = setup([draft, other], {
      pairs: PAIRS,
      matches: PLAYED,
    });

    const result = await startTournamentPage(options("POST"));

    expect(result).toMatchObject({
      status: 409,
      view: {
        step: "refused",
        reason:
          "Ya hay un torneo en juego: Apertura · Regatas. Terminalo o pasalo a borrador antes de empezar este.",
      },
    });
    expect(tournamentWrites(db.calls)).toEqual([]);
  });

  it("names the other tournament when a racing start won (the index refused ours)", async () => {
    const other = tournamentRecord("otro", { name: "Apertura · Regatas" });
    const { db, options } = setup([draft, other], {
      pairs: PAIRS,
      matches: PLAYED,
    });
    db.state.answer = "busy";
    db.state.meanwhile = () => {
      db.rows.set("otro", { ...other, status: "in_progress" });
    };

    const result = await startTournamentPage(options("POST"));

    expect(result).toMatchObject({
      status: 409,
      view: {
        step: "refused",
        reason: LIFECYCLE_MESSAGES.busy("Apertura · Regatas"),
      },
    });
    expect(db.rows.get("t")?.status).toBe("draft");
  });

  it("says the tournament changed when the store refused and the checks find nothing, logging it", async () => {
    const { db, options, logs } = setup([draft], {
      pairs: PAIRS,
      matches: PLAYED,
    });
    db.state.answer = "not-startable";

    const result = await startTournamentPage(options("POST"));

    expect(result).toMatchObject({
      status: 409,
      view: { step: "confirm", failure: "changed" },
    });
    expect(logs).toEqual([
      "Tournaments admin: start of t refused by the store with no check problems (not-startable).",
    ]);
  });

  it.each(["GET", "POST"] as const)(
    "refuses on %s a draft whose stored scoring cannot be read, writing nothing",
    async method => {
      const { db, options } = setup([{ ...draft, scoring: undefined }], {
        pairs: PAIRS,
        matches: PLAYED,
      });

      const result = await startTournamentPage(options(method));

      expect(result).toMatchObject({
        status: 409,
        view: {
          step: "refused",
          reason: LIFECYCLE_MESSAGES.scoringUnreadable,
        },
      });
      expect(tournamentWrites(db.calls)).toEqual([]);
      expect(db.rows.get("t")?.status).toBe("draft");
    }
  );

  it("keeps the confirmation when the write fails, logging no data", async () => {
    const { db, options, logs } = setup([draft], {
      pairs: PAIRS,
      matches: PLAYED,
    });
    db.repository.start = async () => {
      throw new Error("D1_ERROR: network connection lost");
    };

    const result = await startTournamentPage(options("POST"));

    expect(result).toMatchObject({
      status: 503,
      view: { step: "confirm", failure: "save" },
    });
    expect(logs).toEqual([
      "Tournaments admin: start of t failed (Error, D1_ERROR).",
    ]);
  });

  it("refuses a tournament in progress", async () => {
    const { options } = setup([inProgress], { pairs: PAIRS, matches: PLAYED });

    await expect(startTournamentPage(options("GET"))).resolves.toMatchObject({
      status: 409,
      view: { step: "refused", reason: PERMISSION_REASONS.startNotDraft },
    });
  });
});

describe("finishTournamentPage", () => {
  it("finishes a complete tournament and goes back to its screen", async () => {
    const { db, options } = setup([inProgress], {
      pairs: PAIRS,
      matches: PLAYED,
    });

    const result = await finishTournamentPage(options("POST"));

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?terminado=1",
    });
    expect(db.rows.get("t")?.status).toBe("finished");
  });

  it("lists each problem in plain words with a link to fix it, and does not finish", async () => {
    const { db, options } = setup([inProgress], {
      pairs: [
        ...PAIRS,
        storedPair(20, "eva-ruiz", "ana-diaz", { categoryId: "cuarta" }),
      ],
      matches: [
        PLAYED[1],
        storedMatch(3, { sideA: ANA_BETO, sideB: CARO_DANI }),
      ],
    });

    const result = await finishTournamentPage(options("POST"));

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: {
        step: "refused",
        reason: "Antes de terminar el torneo hay que resolver estas 2 cosas:",
        problems: [
          {
            text: "Falta el resultado: Tercera · Zona A · Sáb 13 feb 18:30, Ana Díaz / Beto Paz contra Caro Sosa / Dani Gil.",
            href: "/admin/torneos/t/partidos/3/resultado",
            linkLabel: "Cargar el resultado",
          },
          {
            text: "Cuarta no tiene final.",
            href: "/admin/torneos/t/partidos?dia=todos&categoria=cuarta",
            linkLabel: "Ver los partidos de Cuarta",
          },
        ],
      },
    });
    expect(tournamentWrites(db.calls)).toEqual([]);
    expect(db.rows.get("t")?.status).toBe("in_progress");
  });

  it("refuses an empty tournament: no pairs and no matches", async () => {
    const { db, options } = setup([inProgress]);

    const result = await finishTournamentPage(options("POST"));

    expect(result).toMatchObject({
      status: 409,
      view: {
        step: "refused",
        reason: "Antes de terminar el torneo hay que resolver estas 2 cosas:",
        problems: [
          {
            text: "El torneo no tiene parejas.",
            href: "/admin/torneos/t",
            linkLabel: "Ver las categorías",
          },
          {
            text: "El torneo no tiene partidos.",
            href: "/admin/torneos/t/partidos?dia=todos",
            linkLabel: "Ver los partidos",
          },
        ],
      },
    });
    expect(tournamentWrites(db.calls)).toEqual([]);
  });

  it("says a match without its pairs needs them, linking to the match, not to its result", async () => {
    const { options } = setup([inProgress], {
      pairs: PAIRS,
      matches: [PLAYED[1], storedMatch(3, { sideA: ANA_BETO })],
    });

    const result = await finishTournamentPage(options("GET"));

    expect(result).toMatchObject({
      status: 409,
      view: {
        problems: [
          {
            text: "Faltan las parejas: Tercera · Zona A · Sáb 13 feb 18:30, Ana Díaz / Beto Paz contra A definir.",
            href: "/admin/torneos/t/partidos/3",
            linkLabel: "Elegir las parejas",
          },
        ],
      },
    });
  });

  it("lists a result that is not complete under the scoring", async () => {
    const { options } = setup([inProgress], {
      pairs: PAIRS,
      matches: [
        PLAYED[1],
        storedMatch(3, {
          sideA: ANA_BETO,
          sideB: CARO_DANI,
          sets: [[12, 3]],
        }),
      ],
    });

    const result = await finishTournamentPage(options("GET"));

    expect(result).toMatchObject({
      status: 409,
      view: {
        reason: "Antes de terminar el torneo hay que resolver esto:",
        problems: [{ linkLabel: "Corregir el resultado" }],
      },
    });
  });

  it("lists the problems when a result was cleared between the check and the write", async () => {
    const { db, matches, options } = setup([inProgress], {
      pairs: PAIRS,
      matches: PLAYED,
    });
    db.state.answer = "not-finishable";
    db.state.meanwhile = () => {
      matches.rows[0].sets = null;
    };

    const result = await finishTournamentPage(options("POST"));

    expect(result).toMatchObject({
      status: 409,
      view: {
        step: "refused",
        problems: [{ href: "/admin/torneos/t/partidos/1/resultado" }],
      },
    });
    expect(db.rows.get("t")?.status).toBe("in_progress");
  });

  it("refuses a draft", async () => {
    const { options } = setup([draft], { pairs: PAIRS, matches: PLAYED });

    await expect(finishTournamentPage(options("POST"))).resolves.toMatchObject({
      status: 409,
      view: { step: "refused", reason: PERMISSION_REASONS.notInProgress },
    });
  });
});

describe("returnToDraftPage", () => {
  it("sends a tournament in progress back to draft and goes back to its screen", async () => {
    const { db, matches, options } = setup([inProgress], {
      pairs: PAIRS,
      matches: PLAYED,
    });

    const result = await returnToDraftPage(options("POST"));

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?borrador=1",
    });
    expect(db.rows.get("t")?.status).toBe("draft");
    // The results are kept.
    expect(matches.rows.map(row => row.sets)).toEqual(
      PLAYED.map(row => row.sets)
    );
  });

  it("refuses a draft", async () => {
    const { db, options } = setup([draft]);

    await expect(returnToDraftPage(options("GET"))).resolves.toMatchObject({
      status: 409,
      view: { step: "refused", reason: PERMISSION_REASONS.notInProgress },
    });
    expect(tournamentWrites(db.calls)).toEqual([]);
  });
});

const handlers = {
  startTournamentPage,
  finishTournamentPage,
  returnToDraftPage,
};

describe.each([
  [
    "start",
    startTournamentPage,
    draft,
    "in_progress",
    "/admin/torneos/t?empezado=1",
  ],
  [
    "finish",
    finishTournamentPage,
    inProgress,
    "finished",
    "/admin/torneos/t?terminado=1",
  ],
  [
    "return-to-draft",
    returnToDraftPage,
    inProgress,
    "draft",
    "/admin/torneos/t?borrador=1",
  ],
] as const)("a repeated %s POST", (_, handler, from, target, location) => {
  it(`lands on the same notice when the tournament is already ${target}, writing nothing`, async () => {
    const { db, options } = setup([{ ...from, status: target }], {
      pairs: PAIRS,
      matches: PLAYED,
    });

    const result = await handler(options("POST"));

    expect(result).toEqual({ kind: "redirect", location });
    expect(tournamentWrites(db.calls)).toEqual([]);
  });
});

describe.each(Object.entries(handlers))("%s", (name, handler) => {
  // A POST of finish on a finished tournament is a repeated finish: it
  // lands on the finish notice (above), so only GET is refused here.
  it.each(
    name === "finishTournamentPage"
      ? (["GET"] as const)
      : (["GET", "POST"] as const)
  )(
    "never moves a finished tournament on %s, writing nothing",
    async method => {
      const { db, options } = setup([finished], {
        pairs: PAIRS,
        matches: PLAYED,
      });

      const result = await handler(options(method));

      expect(result).toMatchObject({
        status: 409,
        view: { step: "refused", reason: PERMISSION_REASONS.finished },
      });
      expect(tournamentWrites(db.calls)).toEqual([]);
      expect(db.rows.get("t")?.status).toBe("finished");
    }
  );

  it.each(["GET", "POST"] as const)(
    "is forbidden to an operator on %s before anything is read",
    async method => {
      const { db, pairs, matches, options } = setup([inProgress], {
        pairs: PAIRS,
        matches: PLAYED,
      });

      const result = await handler(options(method, { panel: operator }));

      expect(result).toEqual({ kind: "forbidden" });
      expect(db.calls).toEqual([]);
      expect(pairs.calls).toEqual([]);
      expect(matches.calls).toEqual([]);
    }
  );

  it("answers 404 for an unknown slug", async () => {
    const { options } = setup([]);

    await expect(handler(options("GET"))).resolves.toEqual({
      kind: "not-found",
    });
  });
});
