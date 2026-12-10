import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../tests/local-d1";

// Fixture ids: tournament 1 (finished) and 2 (draft) at Regatas; players 1-6.
// Pair 1 = (1, 2) and pair 2 = (3, 4) in tournament 1 Tercera; pair 3 = (1, 2)
// in tournament 2 Tercera; pair 4 = (5, 6) in tournament 1 Cuarta. Match 1 is
// a finished grupo match of pairs 1 and 2. Every test starts from this state.
const SETUP = [
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/r.png')",
  ...[1, 2, 3, 4, 5, 6].map(
    id =>
      `INSERT INTO players (id, slug, name) VALUES (${id}, 'jugador-${id}', 'Jugador ${id}')`
  ),
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES (1, 'apertura-regatas', 'Apertura · Regatas', 'regatas', 'finished')",
  "INSERT INTO tournaments (id, slug, name, club_id) VALUES (2, 'clausura-regatas', 'Clausura · Regatas', 'regatas')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (1, 1, 'tercera', 'A', 1, 2)",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (2, 1, 'tercera', 'A', 3, 4)",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (3, 2, 'tercera', 'A', 1, 2)",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (4, 1, 'cuarta', NULL, 5, 6)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, sets, side_a_pair_id, side_b_pair_id) VALUES (1, 'tercera', 'grupo', 1, 'A', '2026-03-07T10:30', '[[12,5],[12,3]]', 1, 2)",
];

// Children first, so RESTRICT never fires. Stages and categories are seeded by
// migrations and no test changes them.
const RESET = [
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
];

/** An insert into `matches` for tournament 1 Tercera with the given columns. */
function matchInsert(columns: Record<string, string | number | null>) {
  const row: Record<string, string | number | null> = {
    tournament_id: 1,
    category_id: "tercera",
    stage_id: "semifinal",
    number: 100,
    ...columns,
  };
  const values = Object.values(row).map(value =>
    value === null
      ? "NULL"
      : typeof value === "number"
        ? String(value)
        : `'${value}'`
  );
  return `INSERT INTO matches (${Object.keys(row).join(", ")}) VALUES (${values.join(", ")})`;
}

const ONE_PAIR_PER_PLAYER = /pairs_one_pair_per_player/;

describe("stages, tournaments, pairs and matches (migrated local D1)", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const run = (sql: string) => proxy.env.DB.prepare(sql).run();
  const first = <T>(sql: string) => proxy.env.DB.prepare(sql).first<T>();

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  beforeEach(async () => {
    for (const sql of [...RESET, ...SETUP]) await run(sql);
  });

  afterAll(async () => {
    await proxy?.dispose();
  });

  describe("stages", () => {
    it("are seeded in tournament order", async () => {
      const { results } = await proxy.env.DB.prepare(
        "SELECT id, name, sort_order FROM stages ORDER BY sort_order"
      ).all();
      expect(results).toEqual([
        { id: "grupo", name: "Grupo", sort_order: 10 },
        { id: "repechaje", name: "Repechaje", sort_order: 20 },
        { id: "cuartos", name: "Cuartos de final", sort_order: 30 },
        { id: "semifinal", name: "Semifinal", sort_order: 40 },
        { id: "final", name: "Final", sort_order: 50 },
      ]);
    });

    it("refuses two stages with the same sort_order", async () => {
      await expect(
        run(
          "INSERT INTO stages (id, name, sort_order) VALUES ('octavos', 'Octavos', 30)"
        )
      ).rejects.toThrow(/UNIQUE constraint failed: stages.sort_order/);
    });
  });

  describe("tournaments", () => {
    it("defaults to draft with the federation scoring and no delay", async () => {
      const row = await first<{
        status: string;
        scoring: string;
        delay_minutes: number | null;
      }>("SELECT status, scoring, delay_minutes FROM tournaments WHERE id = 2");
      expect(row).toEqual({
        status: "draft",
        scoring: '{"bestOf":3,"targets":[12,12,7]}',
        delay_minutes: null,
      });
    });

    it("refuses a second in_progress tournament", async () => {
      await run(
        "INSERT INTO tournaments (slug, name, club_id, status) VALUES ('en-curso', 'En curso', 'regatas', 'in_progress')"
      );
      await expect(
        run(
          "INSERT INTO tournaments (slug, name, club_id, status) VALUES ('otro-en-curso', 'Otro', 'regatas', 'in_progress')"
        )
      ).rejects.toThrow(/UNIQUE constraint failed: tournaments.status/);
      await expect(
        run("UPDATE tournaments SET status = 'in_progress' WHERE id = 2")
      ).rejects.toThrow(/UNIQUE constraint failed: tournaments.status/);
    });

    it("accepts several draft and finished tournaments", async () => {
      await run(
        "INSERT INTO tournaments (slug, name, club_id, status) VALUES ('viejo', 'Viejo', 'regatas', 'finished')"
      );
      await run(
        "INSERT INTO tournaments (slug, name, club_id) VALUES ('borrador', 'Borrador', 'regatas')"
      );
    });

    it("refuses an unknown status", async () => {
      await expect(
        run(
          "INSERT INTO tournaments (slug, name, club_id, status) VALUES ('x', 'X', 'regatas', 'live')"
        )
      ).rejects.toThrow(/CHECK constraint failed: tournaments_status/);
    });

    it("refuses scoring that is invalid JSON or not a JSON object", async () => {
      for (const scoring of ["{bestOf:3", "[12,12,7]", "3", '"bestOf"']) {
        await expect(
          run(
            `INSERT INTO tournaments (slug, name, club_id, scoring) VALUES ('x', 'X', 'regatas', '${scoring}')`
          )
        ).rejects.toThrow(/CHECK constraint failed: tournaments_scoring_json/);
      }
    });

    it("refuses a negative, fractional or text delay", async () => {
      for (const delay of ["-5", "2.5", "'diez'"]) {
        await expect(
          run(
            `INSERT INTO tournaments (slug, name, club_id, delay_minutes) VALUES ('x', 'X', 'regatas', ${delay})`
          )
        ).rejects.toThrow(/CHECK constraint failed: tournaments_delay_minutes/);
      }
    });

    it("accepts a delay of zero or more whole minutes", async () => {
      await run(
        "INSERT INTO tournaments (slug, name, club_id, delay_minutes) VALUES ('a-tiempo', 'A tiempo', 'regatas', 0)"
      );
      await run("UPDATE tournaments SET delay_minutes = 25 WHERE id = 2");
      await run("UPDATE tournaments SET delay_minutes = NULL WHERE id = 2");
    });

    it("refuses a duplicate slug or an unknown club", async () => {
      await expect(
        run(
          "INSERT INTO tournaments (slug, name, club_id) VALUES ('apertura-regatas', 'X', 'regatas')"
        )
      ).rejects.toThrow(/UNIQUE constraint failed: tournaments.slug/);
      await expect(
        run(
          "INSERT INTO tournaments (slug, name, club_id) VALUES ('x', 'X', 'nadie')"
        )
      ).rejects.toThrow(/FOREIGN KEY constraint failed/);
    });
  });

  describe("pairs", () => {
    it("refuses the same player twice in a pair", async () => {
      await expect(
        run(
          "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 'segunda', 1, 1)"
        )
      ).rejects.toThrow(/CHECK constraint failed: pairs_distinct_players/);
    });

    it("refuses (B, A) after (A, B) in the same tournament and category", async () => {
      await expect(
        run(
          "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 'tercera', 2, 1)"
        )
      ).rejects.toThrow(ONE_PAIR_PER_PLAYER);
    });

    it("refuses a player in two pairs of the same tournament and category on insert", async () => {
      await expect(
        run(
          "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 'tercera', 5, 3)"
        )
      ).rejects.toThrow(ONE_PAIR_PER_PLAYER);
    });

    it("refuses an update that gives a pair a player of another pair", async () => {
      // Pair 1 (1, 2) takes player 3, who is in pair 2.
      await expect(
        run("UPDATE pairs SET player_2_id = 3 WHERE id = 1")
      ).rejects.toThrow(ONE_PAIR_PER_PLAYER);
    });

    it("refuses moving a pair into a category where one of its players already plays", async () => {
      await run(
        "INSERT INTO pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES (5, 1, 'segunda', 5, 2)"
      );
      // Player 5 is in pair 4, tournament 1 Cuarta.
      await expect(
        run("UPDATE pairs SET category_id = 'cuarta' WHERE id = 5")
      ).rejects.toThrow(ONE_PAIR_PER_PLAYER);
    });

    it("refuses moving a pair into a tournament where one of its players already plays", async () => {
      await run(
        "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (2, 'cuarta', 5, 3)"
      );
      // Pair 4 (5, 6) moves from tournament 1 Cuarta to tournament 2 Cuarta,
      // where player 5 now plays.
      await expect(
        run("UPDATE pairs SET tournament_id = 2 WHERE id = 4")
      ).rejects.toThrow(ONE_PAIR_PER_PLAYER);
    });

    it("accepts a player in two categories of one tournament", async () => {
      await run(
        "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 'segunda', 1, 6)"
      );
    });

    it("accepts an update that keeps the pair's own players", async () => {
      await run(
        "UPDATE pairs SET player_1_id = 2, player_2_id = 1, zone = 'B' WHERE id = 1"
      );
    });

    it("accepts an upsert of a pair with its own players", async () => {
      await run(
        "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (1, 1, 'tercera', 'B', 2, 1) ON CONFLICT(id) DO UPDATE SET zone = excluded.zone, player_1_id = excluded.player_1_id, player_2_id = excluded.player_2_id"
      );
      const row = await first<{ zone: string; player_1_id: number }>(
        "SELECT zone, player_1_id FROM pairs WHERE id = 1"
      );
      expect(row).toEqual({ zone: "B", player_1_id: 2 });
    });

    it("refuses an upsert of a pair that takes a player of another pair", async () => {
      // Pair 1 (1, 2) upserted as (1, 3); player 3 is in pair 2.
      await expect(
        run(
          "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (1, 1, 'tercera', 'A', 1, 3) ON CONFLICT(id) DO UPDATE SET player_2_id = excluded.player_2_id"
        )
      ).rejects.toThrow(ONE_PAIR_PER_PLAYER);
    });

    it("refuses a zone of two characters or not A-Z, 0-9", async () => {
      for (const zone of ["AB", "a", "-"]) {
        await expect(
          run(
            `INSERT INTO pairs (tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (2, 'cuarta', '${zone}', 5, 6)`
          )
        ).rejects.toThrow(/CHECK constraint failed: pairs_zone/);
      }
    });

    it("refuses an unknown tournament, category or player", async () => {
      for (const sql of [
        "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (99, 'cuarta', 5, 6)",
        "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (2, 'quinta', 5, 6)",
        "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (2, 'cuarta', 5, 99)",
      ]) {
        await expect(run(sql)).rejects.toThrow(/FOREIGN KEY constraint failed/);
      }
    });

    // Replaces the archive rule that every pair has two registered players.
    it("refuses a pair without two players", async () => {
      for (const sql of [
        "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (2, 'cuarta', NULL, 6)",
        "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (2, 'cuarta', 5, NULL)",
        "INSERT INTO pairs (tournament_id, category_id, player_1_id) VALUES (2, 'cuarta', 5)",
      ]) {
        await expect(run(sql)).rejects.toThrow(/NOT NULL constraint failed/);
      }
    });
  });

  describe("matches", () => {
    // Replaces the archive rule that every category is an official one.
    it("refuses an unknown category", async () => {
      await expect(
        run(
          matchInsert({
            category_id: "quinta",
            side_a_pair_id: null,
            side_b_pair_id: null,
          })
        )
      ).rejects.toThrow(/FOREIGN KEY constraint failed/);
    });

    it("refuses a side that is a pair of another tournament or category", async () => {
      // Pair 3 is in tournament 2; pair 4 is in Cuarta.
      for (const side of [3, 4]) {
        await expect(
          run(matchInsert({ side_a_pair_id: side, side_b_pair_id: 2 }))
        ).rejects.toThrow(/FOREIGN KEY constraint failed/);
        await expect(
          run(matchInsert({ side_a_pair_id: 1, side_b_pair_id: side }))
        ).rejects.toThrow(/FOREIGN KEY constraint failed/);
      }
    });

    it("refuses equal sides", async () => {
      await expect(
        run(matchInsert({ side_a_pair_id: 1, side_b_pair_id: 1 }))
      ).rejects.toThrow(/CHECK constraint failed: matches_distinct_sides/);
    });

    it("refuses sets with a NULL side", async () => {
      await expect(
        run(matchInsert({ side_a_pair_id: 1, sets: "[[12,5]]" }))
      ).rejects.toThrow(/CHECK constraint failed: matches_sets_need_sides/);
      await expect(
        run("UPDATE matches SET side_b_pair_id = NULL WHERE number = 1")
      ).rejects.toThrow(/CHECK constraint failed: matches_sets_need_sides/);
    });

    it("refuses sets that are not a JSON array", async () => {
      for (const sets of ['{"a":1}', "12-5 12-3", "7"]) {
        await expect(
          run(matchInsert({ side_a_pair_id: 1, side_b_pair_id: 2, sets }))
        ).rejects.toThrow(/CHECK constraint failed: matches_sets_json_array/);
      }
    });

    it("refuses a scheduled_at that is not a real YYYY-MM-DDTHH:MM", async () => {
      for (const scheduledAt of [
        "2026-02-30T10:00",
        "2026-13-01T10:00",
        "2026-03-07T29:30",
        "2026-03-07T10:30Z",
        "2026-03-07T10:30:00",
        "",
        "2026-3-07T10:30",
        "2026-03-07 10:30",
        "2026-03-07",
      ]) {
        await expect(
          run(matchInsert({ scheduled_at: scheduledAt }))
        ).rejects.toThrow(/CHECK constraint failed: matches_scheduled_at/);
      }
    });

    it("accepts a YYYY-MM-DDTHH:MM scheduled_at", async () => {
      await run(matchInsert({ scheduled_at: "2026-03-07T10:30" }));
    });

    it("refuses a grupo match without zone", async () => {
      await expect(
        run(
          matchInsert({
            stage_id: "grupo",
            side_a_pair_id: 1,
            side_b_pair_id: 2,
          })
        )
      ).rejects.toThrow(/CHECK constraint failed: matches_grupo_has_zone/);
    });

    it("refuses a zone of two characters", async () => {
      await expect(
        run(matchInsert({ stage_id: "grupo", zone: "AB" }))
      ).rejects.toThrow(/CHECK constraint failed: matches_zone/);
    });

    it("refuses an unknown stage", async () => {
      await expect(run(matchInsert({ stage_id: "octavos" }))).rejects.toThrow(
        /FOREIGN KEY constraint failed/
      );
    });

    it("refuses a duplicate number in the same tournament", async () => {
      await expect(run(matchInsert({ number: 1 }))).rejects.toThrow(
        /UNIQUE constraint failed: matches.tournament_id, matches.number/
      );
    });

    it("accepts a knockout match with NULL sides and no sets", async () => {
      await run(matchInsert({ stage_id: "final" }));
      const row = await first<{ version: number }>(
        "SELECT version FROM matches WHERE tournament_id = 1 AND number = 100"
      );
      expect(row).toEqual({ version: 0 });
    });

    it("accepts a knockout match with a zone", async () => {
      await run(
        matchInsert({
          stage_id: "repechaje",
          zone: "A",
          side_a_pair_id: 1,
          side_b_pair_id: 2,
          scheduled_at: "2026-03-08T18:00",
          sets: "[[12,10],[8,12],[7,5]]",
        })
      );
    });

    it("accepts the same number in another tournament", async () => {
      await run(
        "INSERT INTO matches (tournament_id, category_id, stage_id, number) VALUES (2, 'tercera', 'final', 1)"
      );
    });
  });

  it("restricts deleting a tournament, pair, player, stage or category that rows reference", async () => {
    for (const sql of [
      "DELETE FROM tournaments WHERE id = 1",
      "DELETE FROM pairs WHERE id = 1",
      "DELETE FROM players WHERE id = 1",
      "DELETE FROM stages WHERE id = 'grupo'",
      "DELETE FROM categories WHERE id = 'tercera'",
      "DELETE FROM clubs WHERE id = 'regatas'",
    ]) {
      await expect(run(sql)).rejects.toThrow(/FOREIGN KEY constraint failed/);
    }
  });
});

describe("pairs_unordered_players_unique (without the insert trigger)", () => {
  // The BEFORE INSERT trigger reports a reversed pair first, so this drops it
  // to pin the unique expression index as a second guard on its own.
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const run = (sql: string) => proxy.env.DB.prepare(sql).run();

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    for (const sql of SETUP) await run(sql);
    await run("DROP TRIGGER pairs_one_pair_per_player_insert");
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("refuses (B, A) after (A, B)", async () => {
    await expect(
      run(
        "INSERT INTO pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 'tercera', 2, 1)"
      )
    ).rejects.toThrow(/UNIQUE constraint failed/);
  });
});
