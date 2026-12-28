import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1ArchivedTournamentRepository,
  createD1MatchAdminRepository,
  createD1PairAdminRepository,
  createD1PublicReads,
} from "./d1";
import type { MatchGuard, MatchWrite } from "./types";

// Corrections to a finished tournament (issue 30) in the store: a write
// lands only with the stamp of the state the handler checked, read in the
// same request, and only while the tournament is still finished. Tournament
// 1 is finished (Tercera: pairs 10 and 20 in zone A play a group match and
// the final, both with results; pair 30 plays none); 2 is a draft. The
// players have a category and a position, so they count in the annual
// tables.
const RESET = [
  "DELETE FROM player_categories",
  "DELETE FROM player_positions",
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana-diaz', 'Ana Díaz'), (2, 'beto-paz', 'Beto Paz'), (3, 'caro-sosa', 'Caro Sosa'), (4, 'dani-gil', 'Dani Gil'), (5, 'eva-ruiz', 'Eva Ruiz'), (6, 'fede-luna', 'Fede Luna')",
  "INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '2025-01-01', 'tercera'), (2, '2025-01-01', 'tercera'), (3, '2025-01-01', 'tercera'), (4, '2025-01-01', 'tercera')",
  "INSERT INTO player_positions (player_id, year, position) VALUES (1, 2026, 'delantero'), (2, 2026, 'zaguero'), (3, 2026, 'delantero'), (4, 2026, 'zaguero')",
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES (1, 'terminado', 'Clausura Terminado 2026', 'regatas', 'finished'), (2, 'borrador', 'Borrador', 'regatas', 'draft')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (10, 1, 'tercera', 'A', 1, 2), (20, 1, 'tercera', 'A', 3, 4), (30, 1, 'tercera', NULL, 5, 6)",
  `INSERT INTO matches (id, tournament_id, category_id, stage_id, number, zone, scheduled_at, side_a_pair_id, side_b_pair_id, sets, version) VALUES
    (1, 1, 'tercera', 'grupo', 1, 'A', '2026-11-07T18:30', 10, 20, '[[12,8],[12,10]]', 2),
    (2, 1, 'tercera', 'final', 2, NULL, '2026-11-08T12:00', 10, 20, '[[12,3],[12,4]]', 2)`,
];

const SCORING = { bestOf: 3, targets: [12, 12, 7] };
const guard = (version = 2): MatchGuard => ({
  expectedVersion: version,
  expectedUpdatedAt: null,
  expectedNumber: 1,
});
const result = (finishedStamp?: string) => ({
  tournamentSlug: "terminado",
  id: 1,
  ...guard(),
  sets: [
    [12, 5],
    [12, 6],
  ] as [number, number][],
  note: null,
  scoring: SCORING,
  updatedBy: "u1",
  ...(finishedStamp !== undefined && { finishedStamp }),
});

describe("D1 corrections to a finished tournament", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const matches = () => createD1MatchAdminRepository(proxy.env.DB);
  const pairs = () => createD1PairAdminRepository(proxy.env.DB);
  const status = async () =>
    (
      await proxy.env.DB.prepare(
        "SELECT status FROM tournaments WHERE slug = 'terminado'"
      ).first<{ status: string }>()
    )?.status;
  const setsOf = async (id: number) =>
    (
      await proxy.env.DB.prepare("SELECT sets FROM matches WHERE id = ?")
        .bind(id)
        .first<{ sets: string }>()
    )?.sets;

  /** Every pair and match row, to pin that a refused write wrote nothing. */
  const snapshot = async () => ({
    pairs: (await proxy.env.DB.prepare("SELECT * FROM pairs ORDER BY id").all())
      .results,
    matches: (
      await proxy.env.DB.prepare("SELECT * FROM matches ORDER BY id").all()
    ).results,
  });
  const matchWrite = (): MatchWrite => ({
    tournamentSlug: "terminado",
    categoryId: "tercera",
    stageId: "grupo",
    zone: "A",
    scheduledAt: "2026-11-07T19:00",
    sideA: 10,
    sideB: 20,
    note: null,
    updatedBy: "u1",
  });
  /** Match `id` (version 2, number `id`) moved to 19:00. */
  const matchEdit = (id: number) => ({
    ...matchWrite(),
    id,
    ...guard(),
    expectedNumber: id,
  });
  const pairEdit = (
    id: 10 | 20 | 30,
    changes: { zone?: string | null; categoryId?: string } = {}
  ) => {
    const players = {
      10: ["ana-diaz", "beto-paz"],
      20: ["caro-sosa", "dani-gil"],
      30: ["eva-ruiz", "fede-luna"],
    }[id];
    return {
      tournamentSlug: "terminado",
      id,
      categoryId: "tercera",
      zone: id === 30 ? null : "A",
      player1: players[0],
      player2: players[1],
      ...changes,
    };
  };

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("reads a finished tournament's pairs and matches with its stamp, and nothing of one that is not finished", async () => {
    const state = await matches().finishedState("terminado");
    expect(state).toEqual({
      stamp: expect.any(String),
      pairs: [
        { id: 10, categoryId: "tercera", zone: "A" },
        { id: 20, categoryId: "tercera", zone: "A" },
        { id: 30, categoryId: "tercera", zone: null },
      ],
      matches: [
        {
          id: 1,
          categoryId: "tercera",
          stageId: "grupo",
          zone: "A",
          sideA: 10,
          sideB: 20,
          sets: [
            [12, 8],
            [12, 10],
          ],
        },
        {
          id: 2,
          categoryId: "tercera",
          stageId: "final",
          zone: null,
          sideA: 10,
          sideB: 20,
          sets: [
            [12, 3],
            [12, 4],
          ],
        },
      ],
    });
    await expect(matches().finishedState("borrador")).resolves.toBeUndefined();
    await expect(matches().finishedState("nada")).resolves.toBeUndefined();
  });

  it("marks stored sets it cannot read, instead of reading them as no result", async () => {
    await proxy.env.DB.prepare(
      "UPDATE matches SET sets = '[[12,\"x\"]]' WHERE id = 1"
    ).run();
    const state = await createD1MatchAdminRepository(
      proxy.env.DB,
      () => {}
    ).finishedState("terminado");
    expect(state!.matches[0]).toMatchObject({ sets: null, unreadable: true });
    expect(state!.matches[1]).not.toHaveProperty("unreadable");
  });

  it("changes the stamp with any match write and any pair category change, and only then", async () => {
    const before = (await matches().finishedState("terminado"))!.stamp;
    expect((await matches().finishedState("terminado"))!.stamp).toBe(before);

    await proxy.env.DB.prepare(
      "UPDATE pairs SET category_id = 'cuarta' WHERE id = 30"
    ).run();
    const afterPair = (await matches().finishedState("terminado"))!.stamp;
    expect(afterPair).not.toBe(before);

    await proxy.env.DB.prepare(
      "UPDATE matches SET note = 'x', version = version + 1, updated_at = '2026-12-01T00:00:00.000Z' WHERE id = 2"
    ).run();
    expect((await matches().finishedState("terminado"))!.stamp).not.toBe(
      afterPair
    );
  });

  it("saves a corrected result with the fresh stamp, and the tournament stays finished", async () => {
    const { stamp } = (await matches().finishedState("terminado"))!;
    await expect(matches().saveResult(result(stamp))).resolves.toBe("saved");
    expect(await setsOf(1)).toBe("[[12,5],[12,6]]");
    expect(await status()).toBe("finished");
  });

  it("writes nothing to a finished tournament without a stamp: result, match edit, match delete, pair add and pair edit", async () => {
    await proxy.env.DB.prepare(
      "INSERT INTO matches (id, tournament_id, category_id, stage_id, number, zone, scheduled_at, version) VALUES (3, 1, 'tercera', 'grupo', 3, 'A', '2026-11-07T20:00', 1)"
    ).run();
    const before = await snapshot();

    await expect(matches().saveResult(result())).resolves.toBe("not-editable");
    await expect(matches().update(matchEdit(1))).resolves.toBe("not-editable");
    await expect(
      matches().delete({
        tournamentSlug: "terminado",
        id: 3,
        expectedVersion: 1,
        expectedUpdatedAt: null,
        expectedNumber: 3,
      })
    ).resolves.toBe("not-deletable");
    await expect(
      pairs().create({
        tournamentSlug: "terminado",
        categoryId: "tercera",
        zone: null,
        player1: "ana-diaz",
        player2: "caro-sosa",
      })
    ).resolves.toBe("not-editable");
    await expect(pairs().update(pairEdit(30, { zone: "B" }))).resolves.toBe(
      "not-editable"
    );

    expect(await snapshot()).toEqual(before);
  });

  it("never adds a match to a finished tournament, even with a fresh stamp", async () => {
    const before = await snapshot();
    const { stamp } = (await matches().finishedState("terminado"))!;
    await expect(
      matches().create({
        ...matchWrite(),
        scheduledAt: "2026-11-08T15:00",
        sideA: null,
        sideB: null,
        finishedStamp: stamp,
      })
    ).resolves.toBe("not-editable");
    expect(await snapshot()).toEqual(before);
  });

  it("writes nothing when another correction landed after the check (a stale stamp)", async () => {
    const { stamp } = (await matches().finishedState("terminado"))!;
    // Another tab moves the final to a semifinal in between.
    await proxy.env.DB.prepare(
      "UPDATE matches SET stage_id = 'semifinal', version = version + 1, updated_at = '2026-12-01T00:00:00.000Z' WHERE id = 2"
    ).run();
    const before = await snapshot();

    await expect(matches().saveResult(result(stamp))).resolves.toBe(
      "not-editable"
    );
    await expect(
      matches().update({ ...matchEdit(1), finishedStamp: stamp })
    ).resolves.toBe("not-editable");
    await expect(
      pairs().update({ ...pairEdit(30, { zone: "B" }), finishedStamp: stamp })
    ).resolves.toBe("not-editable");
    expect(await snapshot()).toEqual(before);
  });

  it("writes nothing when another tab changed a pair's category after the check", async () => {
    const { stamp } = (await matches().finishedState("terminado"))!;
    await proxy.env.DB.prepare(
      "UPDATE pairs SET category_id = 'cuarta' WHERE id = 30"
    ).run();
    const before = await snapshot();

    await expect(matches().saveResult(result(stamp))).resolves.toBe(
      "not-editable"
    );
    await expect(
      matches().update({ ...matchEdit(1), finishedStamp: stamp })
    ).resolves.toBe("not-editable");
    expect(await snapshot()).toEqual(before);
  });

  it("edits a match and a pair of a finished tournament with the fresh stamp", async () => {
    let { stamp } = (await matches().finishedState("terminado"))!;
    await expect(
      matches().update({
        ...matchEdit(1),
        note: "Corregido",
        finishedStamp: stamp,
      })
    ).resolves.toBe("updated");

    ({ stamp } = (await matches().finishedState("terminado"))!);
    await expect(
      pairs().update({ ...pairEdit(30, { zone: "B" }), finishedStamp: stamp })
    ).resolves.toBe("updated");
    expect(await status()).toBe("finished");
  });

  it("writes a swap's inverted sets with the sides, in one statement", async () => {
    const { stamp } = (await matches().finishedState("terminado"))!;
    await expect(
      matches().update({
        ...matchEdit(1),
        sideA: 20,
        sideB: 10,
        sets: [
          [8, 12],
          [10, 12],
        ],
        finishedStamp: stamp,
      })
    ).resolves.toBe("updated");
    const row = await proxy.env.DB.prepare(
      "SELECT side_a_pair_id AS a, side_b_pair_id AS b, sets FROM matches WHERE id = 1"
    ).first();
    expect(row).toEqual({ a: 20, b: 10, sets: "[[8,12],[10,12]]" });
  });

  it("refuses a new zone for a pair with a group result, even with a fresh stamp", async () => {
    const before = await snapshot();
    const { stamp } = (await matches().finishedState("terminado"))!;
    await expect(
      pairs().update({ ...pairEdit(10, { zone: "B" }), finishedStamp: stamp })
    ).resolves.toBe("not-editable");
    expect(await snapshot()).toEqual(before);
  });

  it("never uses a stamp to write to a tournament that is not finished", async () => {
    const { stamp } = (await matches().finishedState("terminado"))!;
    await expect(
      pairs().create({
        tournamentSlug: "borrador",
        categoryId: "tercera",
        zone: null,
        player1: "ana-diaz",
        player2: "caro-sosa",
        finishedStamp: stamp,
      })
    ).resolves.toBe("not-editable");
  });

  it("still never clears a result of a finished tournament", async () => {
    await expect(
      matches().clearResult({
        tournamentSlug: "terminado",
        id: 1,
        ...guard(),
        updatedBy: "u1",
      })
    ).resolves.toBe("not-editable");
    expect(await setsOf(1)).toBe("[[12,8],[12,10]]");
  });

  it("shows a corrected result on the next read of the public tournament, the player profiles and the annual table", async () => {
    const tournaments = createD1ArchivedTournamentRepository(proxy.env.DB);
    const reads = createD1PublicReads(proxy.env.DB);
    const wins = async (slug: string) =>
      (await reads.profile(slug)).records.map(record => ({
        titulos: record.titulos,
        ganados: record.partidosGanados,
        perdidos: record.partidosPerdidos,
      }));
    const table = async () =>
      Object.fromEntries(
        (await reads.annualFigures(["terminado"], "Tercera")).map(entry => [
          entry.player.id,
          entry.figures,
        ])
      );

    // Before: pair 10 (Ana and Beto) won both, the final too.
    expect(await wins("ana-diaz")).toEqual([
      { titulos: 1, ganados: 2, perdidos: 0 },
    ]);
    expect((await table())["caro-sosa"]).toMatchObject({
      titulos: 0,
      partidosGanados: 0,
    });

    // The admin corrects the final: pair 20 won it.
    const { stamp } = (await matches().finishedState("terminado"))!;
    await expect(
      matches().saveResult({
        ...result(stamp),
        id: 2,
        expectedNumber: 2,
        sets: [
          [3, 12],
          [4, 12],
        ],
      })
    ).resolves.toBe("saved");

    const final = (await tournaments.get("terminado"))!.partidos.find(
      partido => partido.fase === "final"
    );
    expect(final).toMatchObject({
      sets: [
        [3, 12],
        [4, 12],
      ],
    });
    expect(await wins("ana-diaz")).toEqual([
      { titulos: 0, ganados: 1, perdidos: 1 },
    ]);
    expect(await wins("caro-sosa")).toEqual([
      { titulos: 1, ganados: 1, perdidos: 1 },
    ]);
    const after = await table();
    expect(after["ana-diaz"]).toMatchObject({
      titulos: 0,
      partidosGanados: 1,
      partidosPerdidos: 1,
    });
    expect(after["caro-sosa"]).toMatchObject({
      titulos: 1,
      partidosGanados: 1,
      partidosPerdidos: 1,
    });
    expect(await status()).toBe("finished");
  });
});
