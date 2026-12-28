import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../tests/local-d1";

// Fixture ids: evento 1 (finished) and 2 (draft) at Regatas; players 1-6.
// Categories: 1 = evento 1 "Núcleo A", 2 = evento 1 "Goma B", 3 = evento 2
// "Núcleo A". Pair 1 = (1, 2) and pair 2 = (3, 4) in category 1; pair 3 =
// (1, 2) in category 3 (evento 2); pair 4 = (5, 6) in category 2. Match 1 is
// a finished grupo match of pairs 1 and 2. Operator op-1 runs evento 1. Every
// test starts from this state.
const SCORING = '{"bestOf":1,"targets":[21]}';
const SETUP = [
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/r.png')",
  ...[1, 2, 3, 4, 5, 6].map(
    id =>
      `INSERT INTO players (id, slug, name) VALUES (${id}, 'jugador-${id}', 'Jugador ${id}')`
  ),
  "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES (1, 'nucleo-gye', 'Núcleo GYE', 'regatas', 'finished')",
  "INSERT INTO unofficial_tournaments (id, slug, name, club_id) VALUES (2, 'verano', 'Verano', 'regatas')",
  `INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES (1, 1, 'Núcleo A', '${SCORING}', 10)`,
  `INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES (2, 1, 'Goma B', '${SCORING}', 20)`,
  `INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES (3, 2, 'Núcleo A', '${SCORING}', 10)`,
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (1, 1, 1, 'A', 1, 2)",
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (2, 1, 1, 'A', 3, 4)",
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (3, 2, 3, 'A', 1, 2)",
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (4, 1, 2, NULL, 5, 6)",
  "INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, sets, side_a_pair_id, side_b_pair_id) VALUES (1, 1, 'grupo', 1, 'A', '2026-12-13T10:30', '[[21,15]]', 1, 2)",
  "INSERT INTO user (id, name, email, role) VALUES ('op-1', 'Operadora Uno', 'op1@example.com', 'user')",
  "INSERT INTO unofficial_tournament_operators (tournament_id, user_id) VALUES (1, 'op-1')",
];

// Children first, so RESTRICT never fires. Stages are seeded by a migration
// and no test changes them.
const RESET = [
  "DELETE FROM unofficial_tournament_operators",
  "DELETE FROM user",
  "DELETE FROM unofficial_matches",
  "DELETE FROM unofficial_pairs",
  "DELETE FROM unofficial_categories",
  "DELETE FROM unofficial_tournaments",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
];

/** An insert into `unofficial_matches` for evento 1 category 1. */
function matchInsert(columns: Record<string, string | number | null>) {
  const row: Record<string, string | number | null> = {
    tournament_id: 1,
    category_id: 1,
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
  return `INSERT INTO unofficial_matches (${Object.keys(row).join(", ")}) VALUES (${values.join(", ")})`;
}

describe("unofficial tournament tables (migrated local D1)", () => {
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

  it("creates the five tables and no trigger on them", async () => {
    const { results } = await proxy.env.DB.prepare(
      "SELECT type, name FROM sqlite_master WHERE (type = 'table' OR type = 'trigger') AND (name LIKE 'unofficial%' OR tbl_name LIKE 'unofficial%') ORDER BY type, name"
    ).all();
    expect(results).toEqual([
      { type: "table", name: "unofficial_categories" },
      { type: "table", name: "unofficial_matches" },
      { type: "table", name: "unofficial_pairs" },
      { type: "table", name: "unofficial_tournament_operators" },
      { type: "table", name: "unofficial_tournaments" },
    ]);
  });

  describe("unofficial_tournaments", () => {
    it("defaults to draft with no delay", async () => {
      const row = await first<{ status: string; delay_minutes: null }>(
        "SELECT status, delay_minutes FROM unofficial_tournaments WHERE id = 2"
      );
      expect(row).toEqual({ status: "draft", delay_minutes: null });
    });

    it("accepts two eventos in_progress at once", async () => {
      await run(
        "UPDATE unofficial_tournaments SET status = 'in_progress' WHERE id = 2"
      );
      await run(
        "INSERT INTO unofficial_tournaments (slug, name, club_id, status) VALUES ('otro', 'Otro', 'regatas', 'in_progress')"
      );
    });

    it("accepts an evento in_progress alongside a federation tournament in_progress", async () => {
      await run(
        "INSERT INTO tournaments (slug, name, club_id, status) VALUES ('clausura', 'Clausura', 'regatas', 'in_progress')"
      );
      await run(
        "UPDATE unofficial_tournaments SET status = 'in_progress' WHERE id = 2"
      );
    });

    it("refuses an unknown status", async () => {
      await expect(
        run(
          "INSERT INTO unofficial_tournaments (slug, name, club_id, status) VALUES ('x', 'X', 'regatas', 'live')"
        )
      ).rejects.toThrow(
        /CHECK constraint failed: unofficial_tournaments_status/
      );
    });

    it("refuses a negative, fractional or text delay", async () => {
      for (const delay of ["-5", "2.5", "'diez'"]) {
        await expect(
          run(
            `INSERT INTO unofficial_tournaments (slug, name, club_id, delay_minutes) VALUES ('x', 'X', 'regatas', ${delay})`
          )
        ).rejects.toThrow(
          /CHECK constraint failed: unofficial_tournaments_delay_minutes/
        );
      }
    });

    it("refuses a duplicate slug or an unknown club", async () => {
      await expect(
        run(
          "INSERT INTO unofficial_tournaments (slug, name, club_id) VALUES ('nucleo-gye', 'X', 'regatas')"
        )
      ).rejects.toThrow(
        /UNIQUE constraint failed: unofficial_tournaments.slug/
      );
      await expect(
        run(
          "INSERT INTO unofficial_tournaments (slug, name, club_id) VALUES ('x', 'X', 'nadie')"
        )
      ).rejects.toThrow(/FOREIGN KEY constraint failed/);
    });
  });

  describe("unofficial_categories", () => {
    it("refuses scoring that is invalid JSON or not a JSON object", async () => {
      for (const scoring of ["{bestOf:1", "[21]", "21", '"bestOf"']) {
        await expect(
          run(
            `INSERT INTO unofficial_categories (tournament_id, name, scoring, sort_order) VALUES (2, 'Mujeres', '${scoring}', 20)`
          )
        ).rejects.toThrow(
          /CHECK constraint failed: unofficial_categories_scoring_json/
        );
      }
    });

    it("refuses two categories with the same name in one evento", async () => {
      await expect(
        run(
          `INSERT INTO unofficial_categories (tournament_id, name, scoring, sort_order) VALUES (1, 'Núcleo A', '${SCORING}', 30)`
        )
      ).rejects.toThrow(
        /UNIQUE constraint failed: unofficial_categories.tournament_id, unofficial_categories.name/
      );
    });

    it("accepts the same category name in two eventos", async () => {
      await run(
        `INSERT INTO unofficial_categories (tournament_id, name, scoring, sort_order) VALUES (2, 'Goma B', '${SCORING}', 20)`
      );
    });

    it("refuses an unknown evento", async () => {
      await expect(
        run(
          `INSERT INTO unofficial_categories (tournament_id, name, scoring, sort_order) VALUES (99, 'Mujeres', '${SCORING}', 10)`
        )
      ).rejects.toThrow(/FOREIGN KEY constraint failed/);
    });
  });

  describe("unofficial_pairs", () => {
    it("refuses a category of another evento", async () => {
      // Category 3 belongs to evento 2.
      await expect(
        run(
          "INSERT INTO unofficial_pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 3, 5, 6)"
        )
      ).rejects.toThrow(/FOREIGN KEY constraint failed/);
      await expect(
        run("UPDATE unofficial_pairs SET category_id = 3 WHERE id = 4")
      ).rejects.toThrow(/FOREIGN KEY constraint failed/);
    });

    it("refuses the same player twice in a pair", async () => {
      await expect(
        run(
          "INSERT INTO unofficial_pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 2, 1, 1)"
        )
      ).rejects.toThrow(
        /CHECK constraint failed: unofficial_pairs_distinct_players/
      );
    });

    it("refuses (B, A) after (A, B) in the same evento and category", async () => {
      await expect(
        run(
          "INSERT INTO unofficial_pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 1, 2, 1)"
        )
      ).rejects.toThrow(/UNIQUE constraint failed/);
    });

    // Owner, 2026-12-18: Núcleo GYE had Sol Moran in two Núcleo B pairs and
    // Lautaro Quiroga in two Goma pairs, so eventos have no
    // one-pair-per-player-per-category rule.
    it("accepts a player in two pairs of the same evento and category on insert", async () => {
      // Player 1 is in pair 1 (1, 2), category 1.
      await run(
        "INSERT INTO unofficial_pairs (tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (1, 1, 'B', 1, 3)"
      );
    });

    it("accepts an update that gives a pair a player of another pair of the same category", async () => {
      // Pair 2 (3, 4) takes player 1, who is in pair 1.
      await run("UPDATE unofficial_pairs SET player_2_id = 1 WHERE id = 2");
    });

    it("accepts a player in two categories of one evento", async () => {
      // Players 1 and 2 (Gemma Moiso, Benjamín Yornet in Núcleo GYE) also
      // play Goma B.
      await run(
        "INSERT INTO unofficial_pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 2, 1, 2)"
      );
    });

    it("refuses a zone of two characters or not A-Z, 0-9", async () => {
      for (const zone of ["AB", "a", "-"]) {
        await expect(
          run(
            `INSERT INTO unofficial_pairs (tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (2, 3, '${zone}', 5, 6)`
          )
        ).rejects.toThrow(/CHECK constraint failed: unofficial_pairs_zone/);
      }
    });

    it("refuses an unknown evento, category or player", async () => {
      for (const sql of [
        "INSERT INTO unofficial_pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (99, 3, 5, 6)",
        "INSERT INTO unofficial_pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (2, 99, 5, 6)",
        "INSERT INTO unofficial_pairs (tournament_id, category_id, player_1_id, player_2_id) VALUES (2, 3, 5, 99)",
      ]) {
        await expect(run(sql)).rejects.toThrow(/FOREIGN KEY constraint failed/);
      }
    });
  });

  describe("unofficial_matches", () => {
    it("refuses a category of another evento", async () => {
      // Category 3 belongs to evento 2.
      await expect(
        run(
          matchInsert({
            category_id: 3,
            side_a_pair_id: null,
            side_b_pair_id: null,
          })
        )
      ).rejects.toThrow(/FOREIGN KEY constraint failed/);
    });

    it("refuses a side that is a pair of another evento or category", async () => {
      // Pair 3 is in evento 2; pair 4 is in category 2.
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
      ).rejects.toThrow(
        /CHECK constraint failed: unofficial_matches_distinct_sides/
      );
    });

    it("refuses sets with a NULL side", async () => {
      await expect(
        run(matchInsert({ side_a_pair_id: 1, sets: "[[21,15]]" }))
      ).rejects.toThrow(
        /CHECK constraint failed: unofficial_matches_sets_need_sides/
      );
      await expect(
        run(
          "UPDATE unofficial_matches SET side_b_pair_id = NULL WHERE number = 1"
        )
      ).rejects.toThrow(
        /CHECK constraint failed: unofficial_matches_sets_need_sides/
      );
    });

    it("refuses sets that are not a JSON array", async () => {
      for (const sets of ['{"a":1}', "21-15", "7"]) {
        await expect(
          run(matchInsert({ side_a_pair_id: 1, side_b_pair_id: 2, sets }))
        ).rejects.toThrow(
          /CHECK constraint failed: unofficial_matches_sets_json_array/
        );
      }
    });

    it("refuses a scheduled_at that is not a real YYYY-MM-DDTHH:MM", async () => {
      for (const scheduledAt of [
        "2026-02-30T10:00",
        "2026-03-07T29:30",
        "2026-03-07T10:30Z",
        "2026-03-07T10:30:00",
        "2026-03-07 10:30",
        "2026-03-07",
      ]) {
        await expect(
          run(matchInsert({ scheduled_at: scheduledAt }))
        ).rejects.toThrow(
          /CHECK constraint failed: unofficial_matches_scheduled_at/
        );
      }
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
      ).rejects.toThrow(
        /CHECK constraint failed: unofficial_matches_grupo_has_zone/
      );
    });

    it("refuses a zone of two characters", async () => {
      await expect(
        run(matchInsert({ stage_id: "grupo", zone: "AB" }))
      ).rejects.toThrow(/CHECK constraint failed: unofficial_matches_zone/);
    });

    it("refuses an unknown stage", async () => {
      await expect(run(matchInsert({ stage_id: "octavos" }))).rejects.toThrow(
        /FOREIGN KEY constraint failed/
      );
    });

    it("refuses a duplicate number in the same evento", async () => {
      await expect(run(matchInsert({ number: 1 }))).rejects.toThrow(
        /UNIQUE constraint failed: unofficial_matches.tournament_id, unofficial_matches.number/
      );
    });

    it("accepts a knockout match with NULL sides and no sets", async () => {
      await run(matchInsert({ stage_id: "final" }));
      const row = await first<{ version: number }>(
        "SELECT version FROM unofficial_matches WHERE tournament_id = 1 AND number = 100"
      );
      expect(row).toEqual({ version: 0 });
    });

    it("accepts the same number in another evento", async () => {
      await run(
        "INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number) VALUES (2, 3, 'final', 1)"
      );
    });
  });

  describe("unofficial_tournament_operators", () => {
    it("refuses an unknown user or evento", async () => {
      for (const sql of [
        "INSERT INTO unofficial_tournament_operators (tournament_id, user_id) VALUES (2, 'nadie')",
        "INSERT INTO unofficial_tournament_operators (tournament_id, user_id) VALUES (99, 'op-1')",
      ]) {
        await expect(run(sql)).rejects.toThrow(/FOREIGN KEY constraint failed/);
      }
    });

    it("refuses the same operator twice on one evento", async () => {
      await expect(
        run(
          "INSERT INTO unofficial_tournament_operators (tournament_id, user_id) VALUES (1, 'op-1')"
        )
      ).rejects.toThrow(/UNIQUE constraint failed/);
    });

    it("accepts one operator on several eventos", async () => {
      await run(
        "INSERT INTO unofficial_tournament_operators (tournament_id, user_id) VALUES (2, 'op-1')"
      );
    });
  });

  it("restricts deleting an evento, category, pair, player, user, stage or club that rows reference", async () => {
    for (const sql of [
      "DELETE FROM unofficial_tournaments WHERE id = 1",
      "DELETE FROM unofficial_categories WHERE id = 1",
      "DELETE FROM unofficial_pairs WHERE id = 1",
      "DELETE FROM players WHERE id = 1",
      "DELETE FROM user WHERE id = 'op-1'",
      "DELETE FROM stages WHERE id = 'grupo'",
      "DELETE FROM clubs WHERE id = 'regatas'",
    ]) {
      await expect(run(sql)).rejects.toThrow(/FOREIGN KEY constraint failed/);
    }
  });
});
