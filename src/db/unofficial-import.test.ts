import { readFileSync } from "node:fs";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../tests/local-d1";
import {
  buildEventoImportStatements,
  EventoImportError,
  isCloseName,
  parsePlayerDecisions,
  planEventoImport,
  planPlayers,
  readEventoSheet,
  type EventoDetails,
  type EventoSnapshot,
  type RegistryPlayer,
} from "./unofficial-import";

const SNAPSHOT_DIR = new URL(
  "../../.scratch/d1-migration/research/nucleo-gye-2026-snapshot/",
  import.meta.url
);
const read = (file: string) =>
  readFileSync(new URL(file, SNAPSHOT_DIR), "utf8");

const EVENT = JSON.parse(read("evento.json")) as EventoDetails;
const SNAPSHOT: EventoSnapshot = {
  parejas: read("parejas.csv"),
  partidos: read("partidos.csv"),
  estado: read("estado.csv"),
};

/** The snapshot with one `partidos` row replaced, found by its sheet id. */
function withMatchRow(id: string, row: string): EventoSnapshot {
  const lines = SNAPSHOT.partidos.split("\n");
  const index = lines.findIndex(line => line.startsWith(`"${id}",`));
  lines[index] = row;
  return { ...SNAPSHOT, partidos: lines.join("\n") };
}

/** Three registry players the snapshot names exactly. */
const REGISTRY: RegistryPlayer[] = [
  { slug: "lautaro-quiroga", name: "Lautaro Quiroga" },
  { slug: "francisco-crespo", name: "Francisco Crespo" },
  { slug: "mariano-briffi", name: "Mariano Briffi" },
  { slug: "nicolas-quiroga", name: "Nicolás Quiroga" },
];

const sheet = (snapshot = SNAPSHOT) => readEventoSheet(EVENT, snapshot);
const matchNumbered = (n: number, snapshot = SNAPSHOT) =>
  sheet(snapshot).matches.find(match => match.number === n)!;

describe("readEventoSheet (snapshot quirks)", () => {
  it("reads the snapshot: 19 pairs and 30 matches, no problem", () => {
    const { pairs, matches, problems, warnings } = sheet();
    expect(pairs).toHaveLength(19);
    expect(matches).toHaveLength(30);
    expect(problems).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("takes pairs from the parejas tab and ignores the stale equipo_a/equipo_b, dia and the empty-header column", () => {
    // Row 1 says "Enrique Ricci / Nicolas Quiroga" in equipo_b; the pair
    // N2A-2 is Enrique Ricci / Sol Moran.
    const match = matchNumbered(1);
    expect(match).toEqual({
      id: "1",
      fase: "grupo",
      invalidResult: false,
      number: 1,
      categoria: "Núcleo B",
      stageId: "grupo",
      zona: "A",
      scheduledAt: "2026-12-04T17:35",
      sets: [[21, 13]],
      sideA: "N2A-1",
      sideB: "N2A-2",
    });
    const pair = sheet().pairs.find(p => p.id === "N2A-2")!;
    expect([pair.jugador_1, pair.jugador_2]).toEqual([
      "Enrique Ricci",
      "Sol Moran",
    ]);
  });

  it("maps semi to the semifinal stage", () => {
    expect(matchNumbered(23).stageId).toBe("semifinal");
    expect(matchNumbered(22).stageId).toBe("final");
    expect(matchNumbered(25).stageId).toBe("cuartos");
  });

  it('parses zero-padded scores: "09-21" is [[9,21]], "21-04" is [[21,4]]', () => {
    expect(matchNumbered(2).sets).toEqual([[9, 21]]);
    expect(matchNumbered(19).sets).toEqual([[21, 4]]);
    expect(matchNumbered(29).sets).toEqual([[5, 21]]);
  });

  it("keeps the zone A of the knockout matches", () => {
    expect(matchNumbered(30).zona).toBe("A");
  });

  it("fails a result that is not valid under the category's scoring", () => {
    const { problems } = sheet(
      withMatchRow(
        "2",
        '"2","Viernes","2026-12-04","19:40","Goma","grupo","A","GA-1","","GA-2","","21-12 21-15","",""'
      )
    );
    expect(problems).toEqual([
      expect.stringMatching(/^match 2: the result "21-12 21-15" is not valid/),
    ]);
  });

  it("fails a match without a result through the finish checks", () => {
    const { problems } = sheet(
      withMatchRow(
        "2",
        '"2","Viernes","2026-12-04","19:40","Goma","grupo","A","GA-1","","GA-2","","","",""'
      )
    );
    expect(problems).toEqual(["match 2: it has no result."]);
  });

  it("fails an unknown pair id", () => {
    const { problems } = sheet(
      withMatchRow(
        "2",
        '"2","Viernes","2026-12-04","19:40","Goma","grupo","A","GA-9","","GA-2","","09-21","",""'
      )
    );
    expect(problems).toEqual(['match 2: side a "GA-9" is not a pair.']);
  });

  it("resolves G:<n> and P:<n> sides to the winner and loser of match n", () => {
    // Goma: GC-3 won semi 27 (21-11) and GA-2 lost quarter 26 (19-21).
    // Match 30 rewritten with references instead of pair ids.
    const snapshot = withMatchRow(
      "30",
      '"30","sábado","2026-12-05","17:05","Goma","final","A","G:27","","P:26","","10-21","",""'
    );
    const final = matchNumbered(30, snapshot);
    expect([final.sideA, final.sideB]).toEqual(["GC-3", "GA-2"]);
  });

  it("fails a reference to a match without a result", () => {
    const snapshot = withMatchRow(
      "30",
      '"30","sábado","2026-12-05","17:05","Goma","final","A","G:99","","GB-1","","10-21","",""'
    );
    expect(sheet(snapshot).problems).toEqual([
      'match 30: side a "G:99" is not a pair.',
    ]);
  });

  it("fails an unknown stage and a category without a final", () => {
    const { problems } = sheet(
      withMatchRow(
        "22",
        '"22","Sábado","2026-12-05","16:15","Núcleo A","finalisima","A","N1A-2","","N1A-1","","14-21","",""'
      )
    );
    expect(problems).toEqual([
      'match 22: the stage "finalisima" is unknown.',
      "Núcleo A: it has no final.",
    ]);
  });

  it("refuses a slug reserved for an admin page, as the admin form does", () => {
    const { problems } = readEventoSheet({ ...EVENT, slug: "nuevo" }, SNAPSHOT);

    expect(problems).toEqual([
      'The evento slug "nuevo" is reserved for an admin page (/admin/eventos/nuevo).',
    ]);
  });

  it("imports nothing from the estado tab's default row", () => {
    expect(sheet().warnings).toEqual([]);
    const { warnings } = sheet({
      ...SNAPSHOT,
      estado:
        '"demora_minutos","mensaje_importante","actualizado_en"\n"15","Se demora","2026-12-05"',
    });
    expect(warnings).toHaveLength(1);
  });
});

describe("parsePlayerDecisions", () => {
  it("reads link and new lines, skipping blanks and comments", () => {
    expect(
      parsePlayerDecisions(
        "# owner\n\nlink Rocio Piperno rocio-piperno\nnew Josefina Lopez\n"
      )
    ).toEqual([
      { kind: "link", name: "Rocio Piperno", slug: "rocio-piperno" },
      { kind: "new", name: "Josefina Lopez" },
    ]);
  });

  it("refuses an unknown line and a name decided twice", () => {
    expect(() => parsePlayerDecisions("keep Sol Moran")).toThrow(/line 1/);
    expect(() => parsePlayerDecisions("link sol-moran")).toThrow(/line 1/);
    expect(() =>
      parsePlayerDecisions("new Sol Moran\nlink Sol Moran sol-moran")
    ).toThrow(/decided twice/);
  });
});

describe("isCloseName", () => {
  it.each([
    ["Rocio Piperno", "Rocío Piperno"],
    ["Josefina Lopez", "Josefina López"],
    ["Sol Moran", "sol  moran"],
    ["Felipe Cordoba", "Felipe Córdova"],
    ["Sol Moran", "Sol Moran Díaz"],
  ])("%s is close to %s", (a, b) => expect(isCloseName(a, b)).toBe(true));

  it.each([
    ["Sol Moran", "Sol Moran"],
    ["Matías Briffi", "Mariano Briffi"],
    ["Lautaro Quiroga", "Nicolás Quiroga"],
    ["Felipe Ricci", "Enrique Ricci"],
  ])("%s is not close to %s", (a, b) => expect(isCloseName(a, b)).toBe(false));
});

describe("planPlayers", () => {
  it("links exact names, creates the rest and lists close names", () => {
    const plan = planPlayers(
      ["Lautaro Quiroga", "Rocio Piperno", "Gemma Moiso", "Gemma Moiso"],
      [
        { slug: "lautaro-quiroga", name: "Lautaro Quiroga" },
        { slug: "rocio-piperno", name: "Rocío Piperno" },
      ],
      []
    );
    expect(plan).toEqual({
      linked: [
        { name: "Lautaro Quiroga", slug: "lautaro-quiroga", decided: false },
      ],
      created: [{ name: "Gemma Moiso", slug: "gemma-moiso", decided: false }],
      undecided: [
        {
          name: "Rocio Piperno",
          candidates: [{ slug: "rocio-piperno", name: "Rocío Piperno" }],
        },
      ],
      problems: [],
    });
  });

  it("follows the owner's decisions", () => {
    const plan = planPlayers(
      ["Rocio Piperno", "Josefina Lopez"],
      [
        { slug: "rocio-piperno", name: "Rocío Piperno" },
        { slug: "josefina-lopez-perez", name: "Josefina López Pérez" },
      ],
      [
        { kind: "link", name: "Rocio Piperno", slug: "rocio-piperno" },
        { kind: "new", name: "Josefina Lopez" },
      ]
    );
    expect(plan.linked).toEqual([
      { name: "Rocio Piperno", slug: "rocio-piperno", decided: true },
    ]);
    expect(plan.created).toEqual([
      { name: "Josefina Lopez", slug: "josefina-lopez", decided: true },
    ]);
    expect(plan.undecided).toEqual([]);
    expect(plan.problems).toEqual([]);
  });

  it("refuses bad decisions", () => {
    const { problems } = planPlayers(
      ["Rocio Piperno", "Sol Moran", "Lautaro Quiroga"],
      [
        { slug: "rocio-piperno", name: "Rocío Piperno" },
        { slug: "lautaro-quiroga", name: "Lautaro Quiroga" },
      ],
      [
        { kind: "new", name: "Rocio Piperno" },
        { kind: "link", name: "Sol Moran", slug: "sol-moran" },
        { kind: "new", name: "Lautaro Quiroga" },
        { kind: "new", name: "Nadie" },
      ]
    );
    expect(problems).toEqual([
      'The decision for "Nadie" names no player of the sheet.',
      'Cannot create "Rocio Piperno": the player "Rocío Piperno" (rocio-piperno) has the same slug. Link it, or rename the sheet name.',
      'The decision links "Sol Moran" to sol-moran, which is not a registry player.',
      '"Lautaro Quiroga" is a registry player (lautaro-quiroga); it links, it cannot be new.',
    ]);
  });

  it("refuses two new names that share a slug", () => {
    const { problems } = planPlayers(
      ["Matías Sibecas", "Matias Sibecas"],
      [],
      []
    );
    expect(problems).toEqual([
      'Cannot create both "Matías Sibecas" and "Matias Sibecas": they share the slug matias-sibecas.',
    ]);
  });
});

describe("planEventoImport and buildEventoImportStatements", () => {
  it("plans the snapshot: 3 categories, 19 pairs, 30 matches, 21 players", () => {
    const plan = planEventoImport(EVENT, SNAPSHOT, REGISTRY, []);
    expect(plan.counts).toEqual({ categories: 3, pairs: 19, matches: 30 });
    expect(plan.linked.map(p => p.slug)).toEqual([
      "lautaro-quiroga",
      "francisco-crespo",
      "mariano-briffi",
    ]);
    expect(plan.created).toHaveLength(18);
    expect(plan.undecided).toEqual([]);
    expect(plan.problems).toEqual([]);
  });

  it("refuses to build while a close name is undecided", () => {
    const registry = [
      ...REGISTRY,
      { slug: "rocio-piperno", name: "Rocío Piperno" },
    ];
    expect(() =>
      buildEventoImportStatements(EVENT, SNAPSHOT, registry, [])
    ).toThrow(EventoImportError);
    expect(() =>
      buildEventoImportStatements(EVENT, SNAPSHOT, registry, [
        { kind: "link", name: "Rocio Piperno", slug: "rocio-piperno" },
      ])
    ).not.toThrow();
  });
});

describe("evento import (migrated local D1)", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const db = () => proxy.env.DB;
  const count = async (sql: string) =>
    (await db().prepare(sql).first<{ n: number }>())!.n;
  const runImport = async (registry: RegistryPlayer[]) => {
    const statements = buildEventoImportStatements(
      EVENT,
      SNAPSHOT,
      registry,
      []
    );
    const results = await db().batch(statements.map(s => db().prepare(s)));
    return results.reduce((n, r) => n + r.meta.changes, 0);
  };

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  beforeEach(async () => {
    for (const sql of [
      "DELETE FROM unofficial_matches",
      "DELETE FROM unofficial_pairs",
      "DELETE FROM unofficial_categories",
      "DELETE FROM unofficial_tournaments",
      "DELETE FROM player_categories",
      "DELETE FROM players",
      "DELETE FROM categories",
      "DELETE FROM clubs",
      "INSERT INTO clubs (id, name, logo_path) VALUES ('gimnasia-y-esgrima', 'Gimnasia y Esgrima', '/g.png')",
      "INSERT INTO categories (id, name, sort_order) VALUES ('primera', 'Primera', 10)",
      ...REGISTRY.map(
        (p, i) =>
          `INSERT INTO players (id, slug, name) VALUES (${i + 1}, '${p.slug}', '${p.name}')`
      ),
      "INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '2026-01-01', 'primera')",
    ])
      await db().prepare(sql).run();
  });

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("writes the evento once, and a second run writes nothing", async () => {
    expect(await runImport(REGISTRY)).toBeGreaterThan(0);

    const evento = await db()
      .prepare(
        "SELECT name, club_id, status, delay_minutes, notice FROM unofficial_tournaments WHERE slug = 'nucleo-gye-2026'"
      )
      .first();
    expect(evento).toEqual({
      name: "Torneo Núcleo GYE",
      club_id: "gimnasia-y-esgrima",
      status: "finished",
      delay_minutes: null,
      notice: null,
    });
    const categories = await db()
      .prepare(
        "SELECT name, scoring, sort_order FROM unofficial_categories ORDER BY sort_order"
      )
      .all();
    expect(categories.results).toEqual([
      {
        name: "Núcleo A",
        scoring: '{"bestOf":1,"targets":[21]}',
        sort_order: 10,
      },
      {
        name: "Núcleo B",
        scoring: '{"bestOf":1,"targets":[21]}',
        sort_order: 20,
      },
      { name: "Goma", scoring: '{"bestOf":1,"targets":[21]}', sort_order: 30 },
    ]);
    expect(await count("SELECT count(*) AS n FROM unofficial_pairs")).toBe(19);
    expect(
      await count(
        "SELECT count(*) AS n FROM unofficial_matches WHERE sets IS NOT NULL AND side_a_pair_id IS NOT NULL AND side_b_pair_id IS NOT NULL AND version = 0"
      )
    ).toBe(30);
    expect(
      await count(
        "SELECT count(*) AS n FROM unofficial_matches WHERE stage_id = 'semifinal'"
      )
    ).toBe(4);

    // Match 1's side b is N2A-2 from the parejas tab, not the stale helper column.
    const sideB = await db()
      .prepare(
        "SELECT p1.name AS a, p2.name AS b FROM unofficial_matches m JOIN unofficial_pairs p ON p.id = m.side_b_pair_id JOIN players p1 ON p1.id = p.player_1_id JOIN players p2 ON p2.id = p.player_2_id WHERE m.number = 1"
      )
      .first();
    expect(sideB).toEqual({ a: "Enrique Ricci", b: "Sol Moran" });

    // 18 new players, no club and no category; the registry is untouched.
    expect(await count("SELECT count(*) AS n FROM players")).toBe(22);
    expect(
      await count("SELECT count(*) AS n FROM players WHERE club_id IS NOT NULL")
    ).toBe(0);
    expect(await count("SELECT count(*) AS n FROM player_categories")).toBe(1);
    expect(await count("SELECT count(*) AS n FROM tournaments")).toBe(0);

    // Second run, with the now larger registry: nothing changes.
    const players = await db()
      .prepare("SELECT slug, name FROM players")
      .all<RegistryPlayer>();
    expect(await runImport(players.results)).toBe(0);
    expect(await count("SELECT count(*) AS n FROM players")).toBe(22);
    expect(await count("SELECT count(*) AS n FROM unofficial_matches")).toBe(
      30
    );
  });

  it("stores each match's stage, zone, time, sets and sides as the sheet says", async () => {
    // Match 28 rewritten with references: G:19 is GB-1, G:25 is GA-3,
    // the pairs the sheet names, so they resolve through the SQL.
    const snapshot = withMatchRow(
      "28",
      '"28","sábado","2026-12-05","15:50","Goma","semi","A","G:19","","G:25","","21-20","",""'
    );
    const statements = buildEventoImportStatements(
      EVENT,
      snapshot,
      REGISTRY,
      []
    );
    await db().batch(statements.map(s => db().prepare(s)));

    const rows = await db()
      .prepare(
        "SELECT m.number, m.stage_id, m.zone, m.scheduled_at, m.sets, " +
          "a1.name || ' / ' || a2.name AS side_a, b1.name || ' / ' || b2.name AS side_b " +
          "FROM unofficial_matches m " +
          "JOIN unofficial_pairs a ON a.id = m.side_a_pair_id JOIN players a1 ON a1.id = a.player_1_id JOIN players a2 ON a2.id = a.player_2_id " +
          "JOIN unofficial_pairs b ON b.id = m.side_b_pair_id JOIN players b1 ON b1.id = b.player_1_id JOIN players b2 ON b2.id = b.player_2_id " +
          "WHERE m.number IN (2, 15, 23, 28, 29, 30) ORDER BY m.number"
      )
      .all();
    const match = (
      number: number,
      stage_id: string,
      scheduled_at: string,
      sets: string,
      side_a: string,
      side_b: string
    ) => ({
      number,
      stage_id,
      zone: number === 15 ? "C" : "A",
      scheduled_at,
      sets,
      side_a,
      side_b,
    });
    expect(rows.results).toEqual([
      match(
        2,
        "grupo",
        "2026-12-04T19:40",
        "[[9,21]]",
        "Angelina Torti / Gemma Moiso",
        "Richard Beltran / Sol Moran"
      ),
      match(
        15,
        "grupo",
        "2026-12-05T10:50",
        "[[16,21]]",
        "Uriel Tobares / Lautaro Quiroga",
        "Enrique Ricci / Matías Briffi"
      ),
      match(
        23,
        "semifinal",
        "2026-12-05T14:40",
        "[[15,21]]",
        "Matías Sibecas / Sol Moran",
        "Benjamín Yornet / Felipe Córdoba"
      ),
      match(
        28,
        "semifinal",
        "2026-12-05T15:50",
        "[[21,20]]",
        "Ciro Beltran / Mariano Briffi",
        "Josefina Lopez / Francisco Crespo"
      ),
      match(
        29,
        "final",
        "2026-12-05T16:40",
        "[[5,21]]",
        "Benjamín Yornet / Felipe Córdoba",
        "Richard Beltran / Lautaro Quiroga"
      ),
      match(
        30,
        "final",
        "2026-12-05T17:05",
        "[[10,21]]",
        "Benjamín Yornet / Felipe Córdoba",
        "Ciro Beltran / Mariano Briffi"
      ),
    ]);
  });

  it("writes nothing into an evento that already had the slug", async () => {
    await db()
      .prepare(
        "INSERT INTO unofficial_tournaments (slug, name, club_id) VALUES ('nucleo-gye-2026', 'Borrador', 'gimnasia-y-esgrima')"
      )
      .run();
    expect(await runImport(REGISTRY)).toBe(0);
    expect(await count("SELECT count(*) AS n FROM unofficial_categories")).toBe(
      0
    );
    expect(await count("SELECT count(*) AS n FROM players")).toBe(4);
  });

  it("leaves nothing when a statement fails", async () => {
    // The SQL was built for a registry with Francisco Crespo, who is gone
    // from the database: his pair finds no player and the batch fails.
    const statements = buildEventoImportStatements(
      EVENT,
      SNAPSHOT,
      REGISTRY,
      []
    );
    await db()
      .prepare("DELETE FROM players WHERE slug = 'francisco-crespo'")
      .run();
    await expect(
      db().batch(statements.map(s => db().prepare(s)))
    ).rejects.toThrow();
    expect(
      await count("SELECT count(*) AS n FROM unofficial_tournaments")
    ).toBe(0);
    expect(await count("SELECT count(*) AS n FROM players")).toBe(3);
  });
});
