import { describe, expect, it } from "vitest";

import { FEDERATION_SCORING_RULE } from "../domain/parse-sets";
import { DEFAULT_TOURNAMENT_SCORING } from "./schema";
import {
  buildAdminSeedSql,
  buildClubSeedSql,
  buildTournamentSeedSql,
  buildTournamentSeedStatements,
  TOURNAMENT_SEED_ROWS_PER_STATEMENT,
  TournamentImportError,
  tournamentImportRefusal,
  type TournamentToImport,
} from "./seed";

describe("buildAdminSeedSql", () => {
  it("inserts the email trimmed and lowercase and skips an existing admin", () => {
    expect(buildAdminSeedSql("  Owner@Example.com ")).toBe(
      "INSERT INTO admins (email) VALUES ('owner@example.com')\n" +
        "ON CONFLICT (email) DO NOTHING;\n"
    );
  });

  it("escapes single quotes", () => {
    expect(buildAdminSeedSql("o'brien@example.com")).toContain(
      "'o''brien@example.com'"
    );
  });

  it("refuses something that is not an email", () => {
    expect(() => buildAdminSeedSql("")).toThrow();
    expect(() => buildAdminSeedSql("owner")).toThrow();
    expect(() => buildAdminSeedSql("a b@example.com")).toThrow();
  });
});

describe("buildClubSeedSql", () => {
  it("inserts each club and skips slugs that already exist", () => {
    const sql = buildClubSeedSql([
      { id: "regatas", name: "Regatas", logoPath: "/images/clubs/regatas.png" },
    ]);

    expect(sql).toBe(
      "INSERT INTO clubs (id, name, logo_path) VALUES\n" +
        "  ('regatas', 'Regatas', '/images/clubs/regatas.png')\n" +
        "ON CONFLICT (id) DO NOTHING;\n"
    );
  });

  it("escapes single quotes in values", () => {
    const sql = buildClubSeedSql([
      { id: "o-higgins", name: "O'Higgins", logoPath: "/o.png" },
    ]);

    expect(sql).toContain("'O''Higgins'");
  });

  it("returns no SQL when there are no clubs", () => {
    expect(buildClubSeedSql([])).toBe("");
  });
});

const categories = [
  { id: "tercera", name: "Tercera", sortOrder: 30 },
  { id: "cuarta", name: "Cuarta", sortOrder: 40 },
];
const playerSlugs = ["ana", "beto", "caro", "dani"];

const pareja = (id: string, jugadores: [string, string]) => ({
  id,
  categoria: "Tercera",
  zona: "A",
  nombre: jugadores.join(" / "),
  jugadores,
});

type Side = TournamentToImport["partidos"][number]["a"];

const side = (p: ReturnType<typeof pareja>): Side => ({
  tipo: "pareja",
  pareja: { id: p.id, categoria: p.categoria, zona: p.zona, nombre: p.nombre },
});

/** A finished one-category tournament: a group match, a semi and the final. */
const tournament = (): TournamentToImport => {
  const p1 = pareja("3A-1", ["ana", "beto"]);
  const p2 = pareja("3A-2", ["caro", "dani"]);
  return {
    slug: "clausura-regatas-2026",
    nombre: "Clausura · O'Regatas",
    fecha: "Agosto 2026",
    clubId: "regatas",
    parejas: [p1, p2],
    partidos: [
      {
        id: "1",
        categoria: "Tercera",
        fase: "grupo",
        zona: "A",
        fecha: "2026-08-17",
        hora: "17:30",
        sets: [
          [12, 5],
          [12, 7],
        ],
        a: side(p1),
        b: side(p2),
      },
      {
        id: "2",
        categoria: "Tercera",
        fase: "semi",
        fecha: "2026-08-27",
        hora: "20:00",
        nota: "adelantado",
        sets: [
          [12, 5],
          [12, 7],
        ],
        a: side(p2),
        b: side(p1),
      },
      {
        id: "12",
        categoria: "Tercera",
        fase: "final",
        zona: "A",
        fecha: "2026-08-28",
        hora: "20:30",
        sets: [
          [10, 12],
          [12, 8],
          [7, 5],
        ],
        a: side(p1),
        b: side(p2),
      },
    ],
  };
};

const build = (tournaments: TournamentToImport[], slugs = playerSlugs) =>
  buildTournamentSeedSql(tournaments, categories, slugs);

describe("buildTournamentSeedSql", () => {
  it("inserts the tournament as finished with the default federation scoring", () => {
    expect(build([tournament()])).toContain(
      "INSERT INTO tournaments (slug, name, club_id, status, scoring) VALUES\n" +
        `  ('clausura-regatas-2026', 'Clausura · O''Regatas', 'regatas', 'finished', '{"bestOf":3,"targets":[12,12,7]}');\n`
    );
  });

  it("runs the finish checks under the rule the default scoring stores", () => {
    expect(JSON.parse(DEFAULT_TOURNAMENT_SCORING)).toEqual({
      bestOf: FEDERATION_SCORING_RULE.mejorDe,
      targets: FEDERATION_SCORING_RULE.tantos,
    });
  });

  it("maps the pair category to its id and finds the tournament and players by slug", () => {
    expect(build([tournament()])).toContain(
      "INSERT INTO pairs (tournament_id, category_id, zone, player_1_id, player_2_id) VALUES\n" +
        "  ((SELECT id FROM tournaments WHERE slug = 'clausura-regatas-2026'), 'tercera', 'A', " +
        "(SELECT id FROM players WHERE slug = 'ana'), (SELECT id FROM players WHERE slug = 'beto')),\n"
    );
  });

  it("numbers matches from their id, maps semi to semifinal, keeps zone and note, and joins date and time", () => {
    const sql = build([tournament()]);

    expect(sql).toContain(
      "  ((SELECT id FROM tournaments WHERE slug = 'clausura-regatas-2026'), 'tercera', 'grupo', 1, 'A', '2026-08-17T17:30', NULL, '[[12,5],[12,7]]', "
    );
    expect(sql).toContain(
      "'tercera', 'semifinal', 2, NULL, '2026-08-27T20:00', 'adelantado', '[[12,5],[12,7]]', "
    );
    // A knockout match keeps its zone (Club Social Maipú has them).
    expect(sql).toContain(
      "'tercera', 'final', 12, 'A', '2026-08-28T20:30', NULL, '[[10,12],[12,8],[7,5]]', "
    );
  });

  it("finds each match side by the pair's tournament, category and players", () => {
    const pairOf = (first: string, second: string) =>
      "(SELECT id FROM pairs WHERE tournament_id = (SELECT id FROM tournaments WHERE slug = 'clausura-regatas-2026') " +
      "AND category_id = 'tercera' " +
      `AND player_1_id = (SELECT id FROM players WHERE slug = '${first}') ` +
      `AND player_2_id = (SELECT id FROM players WHERE slug = '${second}'))`;

    expect(build([tournament()])).toContain(
      `'adelantado', '[[12,5],[12,7]]', ${pairOf("caro", "dani")}, ${pairOf("ana", "beto")})`
    );
  });

  it("inserts tournaments, then pairs, then matches, without skipping conflicts", () => {
    const statements = buildTournamentSeedStatements(
      [tournament()],
      categories,
      playerSlugs
    );

    expect(statements.map(s => s.split(" (")[0])).toEqual([
      "INSERT INTO tournaments",
      "INSERT INTO pairs",
      "INSERT INTO matches",
    ]);
    expect(statements.join("\n")).not.toContain("ON CONFLICT");
  });

  it("splits large inserts into statements of a bounded number of rows", () => {
    const many = Array.from(
      { length: TOURNAMENT_SEED_ROWS_PER_STATEMENT + 1 },
      (_, i) => ({ ...tournament(), slug: `torneo-${i}` })
    );

    const statements = buildTournamentSeedStatements(
      many,
      categories,
      playerSlugs
    );

    expect(
      statements.filter(s => s.startsWith("INSERT INTO tournaments"))
    ).toHaveLength(2);
  });

  it("fails, naming the tournament, on a category without a row", () => {
    const t = tournament();
    const [first, second] = t.parejas;

    expect(() =>
      build([{ ...t, parejas: [{ ...first, categoria: "Quinta" }, second] }])
    ).toThrow(
      /clausura-regatas-2026 \(Clausura · O'Regatas\): .*pair 3A-1: the category "Quinta" has no row/
    );
  });

  it("fails on a stage without a row", () => {
    const t = tournament();
    const [first, ...rest] = t.partidos;

    expect(() =>
      build([{ ...t, partidos: [{ ...first, fase: "octavos" }, ...rest] }])
    ).toThrow(/match 1: the stage "octavos" has no row/);
  });

  it("fails on a player slug without a row", () => {
    expect(() => build([tournament()], ["ana", "beto", "caro"])).toThrow(
      /clausura-regatas-2026 .*pair 3A-2: the player "dani" has no row/
    );
  });

  it("fails on a match side that is a label instead of a pair", () => {
    const t = tournament();
    const [first, ...rest] = t.partidos;

    expect(() =>
      build([
        {
          ...t,
          partidos: [
            { ...first, b: { tipo: "label", label: "1° Zona B" } },
            ...rest,
          ],
        },
      ])
    ).toThrow(/match 1: side b is the label "1° Zona B", not a pair/);
  });

  it("fails on a tournament that fails the finish checks", () => {
    const t = tournament();
    const [first, second] = t.partidos;

    expect(() =>
      build([{ ...t, partidos: [{ ...first, sets: [] }, second] }])
    ).toThrow(
      /clausura-regatas-2026 .*el partido 1 \(Tercera, grupo\) está sin resultado\. .*la categoría Tercera no tiene final\./
    );
  });

  it.each([
    [
      "2026-8-17",
      "17:30",
      /match 1: the date "2026-8-17" is not a real YYYY-MM-DD date/,
    ],
    [
      "2026-02-30",
      "17:30",
      /match 1: the date "2026-02-30" is not a real YYYY-MM-DD date/,
    ],
    ["2026-08-17", "9:30", /match 1: the time "9:30" is not a real HH:MM time/],
    [
      "2026-08-17",
      "24:00",
      /match 1: the time "24:00" is not a real HH:MM time/,
    ],
    [
      "2026-08-17",
      "17:30:00",
      /match 1: the time "17:30:00" is not a real HH:MM time/,
    ],
  ])(
    "fails, naming the tournament, on a match scheduled at %s %s",
    (fecha, hora, message) => {
      const t = tournament();
      const [first, ...rest] = t.partidos;

      expect(() =>
        build([{ ...t, partidos: [{ ...first, fecha, hora }, ...rest] }])
      ).toThrow(new RegExp(`clausura-regatas-2026 .*${message.source}`));
    }
  );

  it("fails, naming the tournament, on a group match without a zone", () => {
    const t = tournament();
    const [first, ...rest] = t.partidos;

    expect(() =>
      build([{ ...t, partidos: [{ ...first, zona: undefined }, ...rest] }])
    ).toThrow(/clausura-regatas-2026 .*match 1: a group match needs a zone\./);
  });

  it("fails, naming the tournament, on a player in two pairs of one category", () => {
    const t = tournament();

    expect(() =>
      build([
        { ...t, parejas: [...t.parejas, pareja("3A-3", ["dani", "ana"])] },
      ])
    ).toThrow(
      /clausura-regatas-2026 .*pair 3A-3: the player "dani" is already in pair 3A-2 of Tercera\. pair 3A-3: the player "ana" is already in pair 3A-1 of Tercera\./
    );
  });

  it("allows a player in pairs of two categories", () => {
    const t = tournament();
    const cuarta = { ...pareja("4A-1", ["ana", "caro"]), categoria: "Cuarta" };

    expect(() => build([{ ...t, parejas: [...t.parejas, cuarta] }])).toThrow(
      /la categoría Cuarta no tiene final/
    );
    expect(() =>
      build([{ ...t, parejas: [...t.parejas, cuarta] }])
    ).not.toThrow(/is already in pair/);
  });

  it("lists the problems of every tournament in one error", () => {
    const a = { ...tournament(), slug: "a-2026", partidos: [] };
    const b = { ...tournament(), slug: "b-2026", partidos: [] };

    let thrown: unknown;
    try {
      build([a, b]);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(TournamentImportError);
    expect((thrown as TournamentImportError).problems).toEqual([
      "a-2026 (Clausura · O'Regatas): la categoría Tercera no tiene final.",
      "b-2026 (Clausura · O'Regatas): la categoría Tercera no tiene final.",
    ]);
  });
});

describe("tournamentImportRefusal", () => {
  it("allows the import into an empty tournaments table", () => {
    expect(tournamentImportRefusal(0)).toBeUndefined();
  });

  it("refuses the import when tournaments already has rows", () => {
    const refusal = tournamentImportRefusal(4);

    expect(refusal).toContain("tournaments already has 4 rows");
    expect(refusal).toContain("one-time");
  });
});
