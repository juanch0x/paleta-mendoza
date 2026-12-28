import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  runBatch,
  scoringChangeStatements,
  type ScoringTarget,
} from "./tournament-tables";

// The issue 25 scoring change, shared by both kinds (issue 36), run on a
// local D1 for each: a federation tournament's scoring and its results,
// and an evento category's scoring and the results of that category only.
// Each kind has the same shape of data: a draft target with two results,
// a sibling in the same draft (another tournament, or another category of
// the evento) with one result that must survive, and a target in progress.

const RESET = [
  "DELETE FROM unofficial_matches",
  "DELETE FROM unofficial_pairs",
  "DELETE FROM unofficial_categories",
  "DELETE FROM unofficial_tournaments",
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/r.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana', 'Ana'), (2, 'beto', 'Beto'), (3, 'caro', 'Caro'), (4, 'dani', 'Dani')",
  // Federation: 1 is the draft target, 2 a sibling draft, 3 in progress.
  "INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES " +
    "(1, 'objetivo', 'Objetivo', 'regatas', 'draft', '{\"bestOf\":3,\"targets\":[12,12,7]}'), " +
    "(2, 'hermano', 'Hermano', 'regatas', 'draft', '{\"bestOf\":3,\"targets\":[12,12,7]}'), " +
    "(3, 'en-juego', 'En juego', 'regatas', 'in_progress', '{\"bestOf\":3,\"targets\":[12,12,7]}')",
  "INSERT INTO pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES " +
    "(10, 1, 'tercera', 1, 2), (11, 1, 'tercera', 3, 4), (20, 2, 'tercera', 1, 2), (21, 2, 'tercera', 3, 4), (30, 3, 'tercera', 1, 2), (31, 3, 'tercera', 3, 4)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES " +
    "(1, 'tercera', 'final', 1, '[[12,1],[12,2]]', 10, 11), (1, 'tercera', 'semifinal', 2, '[[12,3],[12,4]]', 10, 11), (1, 'tercera', 'repechaje', 3, NULL, 10, 11), " +
    "(2, 'tercera', 'final', 1, '[[12,5],[12,6]]', 20, 21), " +
    "(3, 'tercera', 'final', 1, '[[12,5],[12,6]]', 30, 31)",
  // Eventos: 1 is a draft whose category 100 is the target and 101 its
  // sibling; 2 is in progress with category 200.
  "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES " +
    "(1, 'objetivo', 'Objetivo', 'regatas', 'draft'), (2, 'en-juego', 'En juego', 'regatas', 'in_progress')",
  "INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES " +
    "(100, 1, 'Núcleo A', '{\"bestOf\":1,\"targets\":[21]}', 1), (101, 1, 'Núcleo B', '{\"bestOf\":1,\"targets\":[21]}', 2), " +
    "(200, 2, 'Goma', '{\"bestOf\":1,\"targets\":[21]}', 1)",
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES " +
    "(10, 1, 100, 1, 2), (11, 1, 100, 3, 4), (20, 1, 101, 1, 2), (21, 1, 101, 3, 4), (30, 2, 200, 1, 2), (31, 2, 200, 3, 4)",
  "INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES " +
    "(1, 100, 'final', 1, '[[21,1]]', 10, 11), (1, 100, 'semifinal', 2, '[[21,3]]', 10, 11), (1, 100, 'repechaje', 3, NULL, 10, 11), " +
    "(1, 101, 'final', 4, '[[21,5]]', 20, 21), " +
    "(2, 200, 'final', 1, '[[21,5]]', 30, 31)",
];

/** Per kind: the target, its sibling and one in progress, and how to read them. */
const KINDS = [
  {
    kind: "federation",
    target: { kind: "federation", slug: "objetivo" },
    inProgress: { kind: "federation", slug: "en-juego" },
    scoringOf: "SELECT scoring AS s FROM tournaments WHERE slug = 'objetivo'",
    resultsOf:
      "SELECT count(*) AS n FROM matches WHERE tournament_id = 1 AND sets IS NOT NULL",
    siblingResults:
      "SELECT count(*) AS n FROM matches WHERE tournament_id = 2 AND sets IS NOT NULL",
    stamped:
      "SELECT count(*) AS n FROM matches WHERE tournament_id = 1 AND version = 1 AND updated_by = 'u1'",
  },
  {
    kind: "evento",
    target: { kind: "evento", slug: "objetivo", categoryId: 100 },
    inProgress: { kind: "evento", slug: "en-juego", categoryId: 200 },
    scoringOf: "SELECT scoring AS s FROM unofficial_categories WHERE id = 100",
    resultsOf:
      "SELECT count(*) AS n FROM unofficial_matches WHERE category_id = 100 AND sets IS NOT NULL",
    siblingResults:
      "SELECT count(*) AS n FROM unofficial_matches WHERE category_id = 101 AND sets IS NOT NULL",
    stamped:
      "SELECT count(*) AS n FROM unofficial_matches WHERE category_id = 100 AND version = 1 AND updated_by = 'u1'",
  },
] as const satisfies readonly {
  kind: string;
  target: ScoringTarget;
  inProgress: ScoringTarget;
  [query: string]: unknown;
}[];

const NEW_SCORING = { bestOf: 1, targets: [15] };
const NEW_JSON = '{"bestOf":1,"targets":[15]}';

describe.each(KINDS)("the scoring change on a $kind target", kindCase => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const one = async <T>(query: string) =>
    (await proxy.env.DB.prepare(query).first<T>()) as T;
  const change = (target: ScoringTarget, expectedResults: number) =>
    runBatch(
      proxy.env.DB,
      scoringChangeStatements(target, {
        scoring: NEW_SCORING,
        expectedResults,
        updatedBy: "u1",
      })
    );

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("clears the confirmed results of the target only, stamps them, and saves the scoring", async () => {
    const [cleared, saved] = await change(kindCase.target, 2);

    expect(cleared).toHaveLength(2);
    expect(saved).toHaveLength(1);
    expect(await one<{ s: string }>(kindCase.scoringOf)).toEqual({
      s: NEW_JSON,
    });
    expect(await one<{ n: number }>(kindCase.resultsOf)).toEqual({ n: 0 });
    expect(await one<{ n: number }>(kindCase.stamped)).toEqual({ n: 2 });
    // The sibling keeps its result.
    expect(await one<{ n: number }>(kindCase.siblingResults)).toEqual({
      n: 1,
    });
  });

  it("changes nothing when the confirmed count is stale", async () => {
    const [cleared, saved] = await change(kindCase.target, 1);

    expect(cleared).toEqual([]);
    expect(saved).toEqual([]);
    expect(await one<{ n: number }>(kindCase.resultsOf)).toEqual({ n: 2 });
    expect(await one<{ s: string }>(kindCase.scoringOf)).not.toEqual({
      s: NEW_JSON,
    });
  });

  it("saves only the scoring once no result of the target is left, whatever the count", async () => {
    await change(kindCase.target, 2);
    const [cleared, saved] = await change(kindCase.target, 2);

    expect(cleared).toEqual([]);
    expect(saved).toHaveLength(1);
  });

  it("touches nothing outside a draft", async () => {
    const [cleared, saved] = await change(kindCase.inProgress, 1);

    expect(cleared).toEqual([]);
    expect(saved).toEqual([]);
  });
});
