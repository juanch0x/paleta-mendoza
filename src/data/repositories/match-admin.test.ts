import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1MatchAdminRepository } from "./d1";
import type { MatchWrite } from "./types";

// Each test starts from the same tables, written with plain SQL (not through
// the repository under test): tournament 1 is a draft with two pairs in
// Tercera and one in Cuarta, and three matches (11 has a result, 12 has
// both sides a definir and no date); 2 is finished.
const RESET = [
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana-diaz', 'Ana Díaz'), (2, 'beto-paz', 'Beto Paz'), (3, 'caro-sosa', 'Caro Sosa'), (4, 'dani-gil', 'Dani Gil')",
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES (1, 'borrador', 'Borrador', 'regatas', 'draft'), (2, 'viejo', 'Viejo', 'regatas', 'finished')",
  "INSERT INTO pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES (10, 1, 'tercera', 1, 2), (20, 1, 'tercera', 3, 4), (30, 1, 'cuarta', 1, 3), (40, 2, 'tercera', 1, 2)",
  `INSERT INTO matches (id, tournament_id, category_id, stage_id, number, zone, scheduled_at, side_a_pair_id, side_b_pair_id, sets, version) VALUES
    (10, 1, 'tercera', 'grupo', 2, 'A', '2027-02-13T20:00', 10, 20, NULL, 3),
    (11, 1, 'tercera', 'grupo', 1, 'A', '2027-02-13T18:30', 10, 20, '[[12,8],[12,10]]', 5),
    (12, 1, 'tercera', 'final', 3, NULL, NULL, NULL, NULL, NULL, 0),
    (40, 2, 'tercera', 'final', 1, NULL, '2026-12-01T10:00', NULL, NULL, NULL, 0)`,
];

const write = (overrides: Partial<MatchWrite> = {}): MatchWrite => ({
  tournamentSlug: "borrador",
  categoryId: "tercera",
  stageId: "semifinal",
  zone: null,
  number: 7,
  scheduledAt: "2027-02-14T10:00",
  sideA: null,
  sideB: null,
  note: null,
  updatedBy: "u1",
  ...overrides,
});

describe("D1 MatchAdminRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const repository = () => createD1MatchAdminRepository(proxy.env.DB);
  const matchRow = async (id: number) =>
    proxy.env.DB.prepare(
      "SELECT number, scheduled_at, side_a_pair_id, side_b_pair_id, note, version, updated_by, updated_at FROM matches WHERE id = ?"
    )
      .bind(id)
      .first();

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("lists a tournament's matches by date and time, undated last, with the side names and the result", async () => {
    const list = await repository().list("borrador");

    expect(list.map(m => m.id)).toEqual([11, 10, 12]);
    expect(list[0]).toEqual({
      id: 11,
      number: 1,
      categoryId: "tercera",
      stageId: "grupo",
      zone: "A",
      scheduledAt: "2027-02-13T18:30",
      note: null,
      sideA: { pairId: 10, name: "Ana Díaz / Beto Paz" },
      sideB: { pairId: 20, name: "Caro Sosa / Dani Gil" },
      sets: [
        [12, 8],
        [12, 10],
      ],
      version: 5,
      updatedAt: null,
    });
    expect(list[2]).toMatchObject({ sideA: null, sideB: null, sets: null });
  });

  it("counts the matches and those without a result", async () => {
    await expect(repository().counts("borrador")).resolves.toEqual({
      total: 3,
      withoutResult: 2,
    });
    await expect(repository().counts("nada")).resolves.toEqual({
      total: 0,
      withoutResult: 0,
    });
  });

  it("lists the stages in tournament order and the tournament's pairs by name", async () => {
    const stages = await repository().stages();
    expect(stages.map(s => s.id)).toEqual([
      "grupo",
      "repechaje",
      "cuartos",
      "semifinal",
      "final",
    ]);
    await expect(repository().pairOptions("borrador")).resolves.toEqual([
      { id: 10, categoryId: "tercera", name: "Ana Díaz / Beto Paz" },
      { id: 30, categoryId: "cuarta", name: "Ana Díaz / Caro Sosa" },
      { id: 20, categoryId: "tercera", name: "Caro Sosa / Dani Gil" },
    ]);
  });

  it("creates a match with both sides a definir, recording who and version 1", async () => {
    const outcome = await repository().create(write());

    expect(outcome).toEqual({ created: expect.any(Number) });
    const id = (outcome as { created: number }).created;
    expect(await matchRow(id)).toMatchObject({
      number: 7,
      scheduled_at: "2027-02-14T10:00",
      side_a_pair_id: null,
      side_b_pair_id: null,
      version: 1,
      updated_by: "u1",
      updated_at: expect.stringMatching(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
      ),
    });
  });

  it("refuses a used number, a side of another category and an impossible date as a conflict", async () => {
    for (const overrides of [
      { number: 2 },
      { sideA: 30 },
      { sideA: 40 },
      { scheduledAt: "2027-02-30T10:00" },
      { stageId: "grupo", zone: null },
    ]) {
      await expect(repository().create(write(overrides))).resolves.toBe(
        "conflict"
      );
    }
  });

  it("creates nothing in a finished or unknown tournament", async () => {
    await expect(
      repository().create(write({ tournamentSlug: "viejo" }))
    ).resolves.toBe("not-editable");
    await expect(
      repository().create(write({ tournamentSlug: "nada" }))
    ).resolves.toBe("not-editable");
  });

  it("assigns pairs to a match, bumps its version and records who", async () => {
    await expect(
      repository().update({
        ...write({ number: 3, sideA: 10, sideB: 20, updatedBy: "u9" }),
        id: 12,
        expectedVersion: 0,
        expectedUpdatedAt: null,
        expectedNumber: 3,
      })
    ).resolves.toBe("updated");
    expect(await matchRow(12)).toMatchObject({
      side_a_pair_id: 10,
      side_b_pair_id: 20,
      version: 1,
      updated_by: "u9",
    });
  });

  it("writes nothing when the match changed since it was read", async () => {
    await expect(
      repository().update({
        ...write({ number: 2 }),
        id: 10,
        expectedVersion: 2,
        expectedUpdatedAt: null,
        expectedNumber: 2,
      })
    ).resolves.toBe("not-editable");
    expect(await matchRow(10)).toMatchObject({
      version: 3,
      scheduled_at: "2027-02-13T20:00",
    });
  });

  it("writes nothing from a stale form when a deleted match's id was reused by a new one", async () => {
    // A match created (version 1) and deleted as the newest; the next
    // insert reuses its id, also at version 1.
    const first = await repository().create(write({ number: 8 }));
    const id = (first as { created: number }).created;
    await proxy.env.DB.prepare(
      "UPDATE matches SET updated_at = '2026-12-11T10:00:00Z' WHERE id = ?"
    )
      .bind(id)
      .run();
    const seen = {
      expectedVersion: 1,
      expectedUpdatedAt: "2026-12-11T10:00:00Z",
      expectedNumber: 8,
    };
    await expect(
      repository().delete({ tournamentSlug: "borrador", id, ...seen })
    ).resolves.toBe("deleted");
    const second = await repository().create(write({ number: 9 }));
    expect(second).toEqual({ created: id });
    expect(await matchRow(id)).toMatchObject({ version: 1, number: 9 });

    await expect(
      repository().update({ ...write({ number: 8 }), id, ...seen })
    ).resolves.toBe("not-editable");
    await expect(
      repository().update({
        ...write({ number: 8 }),
        id,
        ...seen,
        expectedNumber: 9,
      })
    ).resolves.toBe("not-editable");
    await expect(
      repository().delete({ tournamentSlug: "borrador", id, ...seen })
    ).resolves.toBe("not-deletable");
    expect(await matchRow(id)).toMatchObject({ version: 1, number: 9 });
  });

  it("refuses to empty a side of a match with a result", async () => {
    await expect(
      repository().update({
        ...write({ stageId: "grupo", zone: "A", number: 1, sideA: 10 }),
        id: 11,
        expectedVersion: 5,
        expectedUpdatedAt: null,
        expectedNumber: 1,
      })
    ).resolves.toBe("conflict");
  });

  it("deletes a match without a result, and never one with a result", async () => {
    await expect(
      repository().delete({
        tournamentSlug: "borrador",
        id: 11,
        expectedVersion: 5,
        expectedUpdatedAt: null,
        expectedNumber: 1,
      })
    ).resolves.toBe("not-deletable");
    expect(await matchRow(11)).not.toBeNull();

    await expect(
      repository().delete({
        tournamentSlug: "borrador",
        id: 12,
        expectedVersion: 1,
        expectedUpdatedAt: null,
        expectedNumber: 3,
      })
    ).resolves.toBe("not-deletable");
    await expect(
      repository().delete({
        tournamentSlug: "viejo",
        id: 40,
        expectedVersion: 0,
        expectedUpdatedAt: null,
        expectedNumber: 1,
      })
    ).resolves.toBe("not-deletable");
    await expect(
      repository().delete({
        tournamentSlug: "borrador",
        id: 12,
        expectedVersion: 0,
        expectedUpdatedAt: null,
        expectedNumber: 3,
      })
    ).resolves.toBe("deleted");
    expect(await matchRow(12)).toBeNull();
  });
});
