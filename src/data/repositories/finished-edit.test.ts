import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1MatchAdminRepository,
  createD1PairAdminRepository,
} from "./d1";
import type { MatchGuard } from "./types";

// Corrections to a finished tournament (issue 30) in the store: a write
// lands only with the stamp of the state the handler checked, read in the
// same request, and only while the tournament is still finished. Tournament
// 1 is finished (Tercera: three pairs, a group match and a final, both
// with results);
// 2 is a draft.
const RESET = [
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana-diaz', 'Ana Díaz'), (2, 'beto-paz', 'Beto Paz'), (3, 'caro-sosa', 'Caro Sosa'), (4, 'dani-gil', 'Dani Gil'), (5, 'eva-ruiz', 'Eva Ruiz'), (6, 'fede-luna', 'Fede Luna')",
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES (1, 'terminado', 'Terminado', 'regatas', 'finished'), (2, 'borrador', 'Borrador', 'regatas', 'draft')",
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
        { id: 10, categoryId: "tercera" },
        { id: 20, categoryId: "tercera" },
        { id: 30, categoryId: "tercera" },
      ],
      matches: [
        {
          id: 1,
          categoryId: "tercera",
          stageId: "grupo",
          sets: [
            [12, 8],
            [12, 10],
          ],
        },
        {
          id: 2,
          categoryId: "tercera",
          stageId: "final",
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

  it("writes nothing to a finished tournament without a stamp", async () => {
    await expect(matches().saveResult(result())).resolves.toBe("not-editable");
    await expect(
      pairs().create({
        tournamentSlug: "terminado",
        categoryId: "tercera",
        zone: null,
        player1: "ana-diaz",
        player2: "caro-sosa",
      })
    ).resolves.toBe("not-editable");
    expect(await setsOf(1)).toBe("[[12,8],[12,10]]");
  });

  it("writes nothing when another correction landed after the check (a stale stamp)", async () => {
    const { stamp } = (await matches().finishedState("terminado"))!;
    // Another tab moves the final to a semifinal in between.
    await proxy.env.DB.prepare(
      "UPDATE matches SET stage_id = 'semifinal', version = version + 1, updated_at = '2026-12-01T00:00:00.000Z' WHERE id = 2"
    ).run();

    await expect(matches().saveResult(result(stamp))).resolves.toBe(
      "not-editable"
    );
    await expect(
      matches().update({
        tournamentSlug: "terminado",
        id: 1,
        ...guard(),
        categoryId: "tercera",
        stageId: "grupo",
        zone: "A",
        scheduledAt: "2026-11-07T19:00",
        sideA: 10,
        sideB: 20,
        note: null,
        updatedBy: "u1",
        finishedStamp: stamp,
      })
    ).resolves.toBe("not-editable");
    await expect(
      pairs().update({
        tournamentSlug: "terminado",
        id: 10,
        categoryId: "tercera",
        zone: "A",
        player1: "ana-diaz",
        player2: "beto-paz",
        finishedStamp: stamp,
      })
    ).resolves.toBe("not-editable");
    expect(await setsOf(1)).toBe("[[12,8],[12,10]]");
  });

  it("edits a match and a pair of a finished tournament with the fresh stamp", async () => {
    let { stamp } = (await matches().finishedState("terminado"))!;
    await expect(
      matches().update({
        tournamentSlug: "terminado",
        id: 1,
        ...guard(),
        categoryId: "tercera",
        stageId: "grupo",
        zone: "A",
        scheduledAt: "2026-11-07T19:00",
        sideA: 20,
        sideB: 10,
        note: "Corregido",
        updatedBy: "u1",
        finishedStamp: stamp,
      })
    ).resolves.toBe("updated");

    ({ stamp } = (await matches().finishedState("terminado"))!);
    await expect(
      pairs().update({
        tournamentSlug: "terminado",
        id: 10,
        categoryId: "tercera",
        zone: "B",
        player1: "ana-diaz",
        player2: "beto-paz",
        finishedStamp: stamp,
      })
    ).resolves.toBe("updated");
    expect(await status()).toBe("finished");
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
});
