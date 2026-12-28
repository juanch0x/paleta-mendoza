import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1MatchAdminRepository,
  createD1TournamentAdminRepository,
} from "./d1";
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
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (10, 1, 'tercera', 'A', 1, 2), (20, 1, 'tercera', 'A', 3, 4), (30, 1, 'cuarta', NULL, 1, 3), (40, 2, 'tercera', NULL, 1, 2)",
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
      { id: 10, categoryId: "tercera", name: "Ana Díaz / Beto Paz", zone: "A" },
      {
        id: 30,
        categoryId: "cuarta",
        name: "Ana Díaz / Caro Sosa",
        zone: null,
      },
      {
        id: 20,
        categoryId: "tercera",
        name: "Caro Sosa / Dani Gil",
        zone: "A",
      },
    ]);
  });

  it("creates a match with both sides a definir, recording who and version 1", async () => {
    const outcome = await repository().create(write());

    expect(outcome).toEqual({ created: expect.any(Number) });
    const id = (outcome as { created: number }).created;
    expect(await matchRow(id)).toMatchObject({
      number: 4,
      scheduled_at: "2027-02-14T10:00",
      side_a_pair_id: null,
      side_b_pair_id: null,
      version: 1,
      updated_by: "u1",
      updated_at: expect.stringMatching(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
      ),
    });
  });

  it("gives each new match the next number of its tournament, after the highest, keeping gaps", async () => {
    await proxy.env.DB.prepare("DELETE FROM matches WHERE id = 10").run();
    const first = await repository().create(write());
    const second = await repository().create(
      write({ scheduledAt: "2027-02-14T11:00" })
    );
    const number = async (outcome: unknown) =>
      (await matchRow((outcome as { created: number }).created))?.number;

    // Tournament 1 has numbers 1 and 3 left (2 was deleted): no refill.
    expect(await number(first)).toBe(4);
    expect(await number(second)).toBe(5);
    // Tournament 2's own number 1 does not count.
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'draft' WHERE id = 2"
    ).run();
    const other = await repository().create(write({ tournamentSlug: "viejo" }));
    expect(await number(other)).toBe(2);
  });

  it("keeps the number of a match on an edit", async () => {
    await expect(
      repository().update({
        ...write({ scheduledAt: "2027-02-15T09:00" }),
        id: 12,
        expectedVersion: 0,
        expectedUpdatedAt: null,
        expectedNumber: 3,
      })
    ).resolves.toBe("updated");
    expect(await matchRow(12)).toMatchObject({
      number: 3,
      scheduled_at: "2027-02-15T09:00",
    });
  });

  it("refuses a side of another category and an impossible date as a conflict", async () => {
    for (const overrides of [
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

  describe("two matches at the same time (V1, one court)", () => {
    /** Match 12 (no date), as stored. */
    const edit12 = (overrides: Partial<MatchWrite> = {}) => ({
      ...write(overrides),
      id: 12,
      expectedVersion: 0,
      expectedUpdatedAt: null,
      expectedNumber: 3,
    });

    it("refuses a new match at a time another match of the tournament holds, in any category, as a conflict", async () => {
      await expect(
        repository().create(
          write({ categoryId: "cuarta", scheduledAt: "2027-02-13T20:00" })
        )
      ).resolves.toBe("conflict");
      const { results } = await proxy.env.DB.prepare(
        "SELECT id FROM matches WHERE tournament_id = 1"
      ).all();
      expect(results).toHaveLength(3);
    });

    it("lets a time of another tournament or another minute through", async () => {
      // Match 40 (finished tournament) is at 2026-12-01T10:00.
      for (const scheduledAt of ["2026-12-01T10:00", "2027-02-13T20:01"])
        await expect(
          repository().create(write({ scheduledAt }))
        ).resolves.toMatchObject({ created: expect.any(Number) });
    });

    it("refuses moving a match to a taken time as a conflict, writing nothing", async () => {
      await expect(
        repository().update(edit12({ scheduledAt: "2027-02-13T18:30" }))
      ).resolves.toBe("conflict");
      expect(await matchRow(12)).toMatchObject({
        scheduled_at: null,
        version: 0,
      });
    });

    it("saves other fields of a match that keeps its time, even if another match was stored at it", async () => {
      await proxy.env.DB.prepare(
        "UPDATE matches SET scheduled_at = '2027-02-13T20:00' WHERE id = 12"
      ).run();

      await expect(
        repository().update(
          edit12({ scheduledAt: "2027-02-13T20:00", note: "Cancha 2" })
        )
      ).resolves.toBe("updated");
    });

    it("still says not-editable for a changed match, even at a taken time", async () => {
      await expect(
        repository().update({
          ...edit12({ scheduledAt: "2027-02-13T18:30" }),
          expectedVersion: 9,
        })
      ).resolves.toBe("not-editable");
    });
  });

  it("assigns pairs to a match, bumps its version and records who", async () => {
    await expect(
      repository().update({
        ...write({ sideA: 10, sideB: 20, updatedBy: "u9" }),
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
        ...write(),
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
    // The newest match, created and deleted; the next insert reuses its id,
    // its number and version 1: only `updated_at` differs.
    const first = await repository().create(write());
    const id = (first as { created: number }).created;
    await proxy.env.DB.prepare(
      "UPDATE matches SET updated_at = '2026-12-11T10:00:00.000Z' WHERE id = ?"
    )
      .bind(id)
      .run();
    const seen = {
      expectedVersion: 1,
      expectedUpdatedAt: "2026-12-11T10:00:00.000Z",
      expectedNumber: 4,
    };
    await expect(
      repository().delete({ tournamentSlug: "borrador", id, ...seen })
    ).resolves.toBe("deleted");
    const second = await repository().create(
      write({ scheduledAt: "2027-02-20T09:00" })
    );
    expect(second).toEqual({ created: id });
    expect(await matchRow(id)).toMatchObject({ version: 1, number: 4 });

    await expect(
      repository().update({ ...write(), id, ...seen })
    ).resolves.toBe("not-editable");
    await expect(
      repository().delete({ tournamentSlug: "borrador", id, ...seen })
    ).resolves.toBe("not-deletable");
    expect(await matchRow(id)).toMatchObject({
      version: 1,
      scheduled_at: "2027-02-20T09:00",
    });
  });

  it("refuses to empty a side of a match with a result", async () => {
    await expect(
      repository().update({
        ...write({ stageId: "grupo", zone: "A", sideA: 10 }),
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

  describe("results (issue 24)", () => {
    const resultRow = async (id: number) =>
      proxy.env.DB.prepare(
        "SELECT sets, note, version, updated_by, updated_at FROM matches WHERE id = ?"
      )
        .bind(id)
        .first();
    /** Match 10 as the seed leaves it: both pairs, no result, version 3. */
    const seen10 = {
      expectedVersion: 3,
      expectedUpdatedAt: null,
      expectedNumber: 2,
    };
    /** The seed's scoring (the column's default). */
    const scoring = { bestOf: 3, targets: [12, 12, 7] };

    it("reads one match with its side, category and stage names", async () => {
      expect(await repository().get("borrador", 11)).toMatchObject({
        id: 11,
        number: 1,
        sideA: { pairId: 10, name: "Ana Díaz / Beto Paz" },
        sideB: { pairId: 20, name: "Caro Sosa / Dani Gil" },
        sets: [
          [12, 8],
          [12, 10],
        ],
        version: 5,
        categoryName: "Tercera",
        stageName: "Grupo",
      });
      expect(await repository().get("borrador", 40)).toBeUndefined();
      expect(await repository().get("borrador", 999)).toBeUndefined();
    });

    it("saves a result and its note, bumps the version and records who, to the millisecond", async () => {
      await expect(
        repository().saveResult({
          tournamentSlug: "borrador",
          id: 10,
          ...seen10,
          sets: [
            [12, 0],
            [12, 0],
          ],
          note: "W.O.: no se presentó",
          scoring,
          updatedBy: "u7",
        })
      ).resolves.toBe("saved");

      const row = await resultRow(10);
      expect(row).toMatchObject({
        sets: "[[12,0],[12,0]]",
        note: "W.O.: no se presentó",
        version: 4,
        updated_by: "u7",
      });
      expect(String(row?.updated_at)).toMatch(
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/
      );
      expect((await repository().get("borrador", 10))?.sets).toEqual([
        [12, 0],
        [12, 0],
      ]);
    });

    it("writes nothing when the match changed since the form read it (a conflict)", async () => {
      const save = (expectedVersion: number, games: number) =>
        repository().saveResult({
          tournamentSlug: "borrador",
          id: 10,
          ...seen10,
          expectedVersion,
          sets: [
            [12, games],
            [12, games],
          ],
          note: null,
          scoring,
          updatedBy: "u1",
        });

      await expect(save(3, 1)).resolves.toBe("saved");
      // The second user opened the form at version 3 too.
      await expect(save(3, 2)).resolves.toBe("not-editable");
      expect(await resultRow(10)).toMatchObject({
        sets: "[[12,1],[12,1]]",
        version: 4,
      });
    });

    it("writes no result from a stale form when a deleted match's id was reused", async () => {
      const first = await repository().create(
        write({ sideA: 10, sideB: 20, stageId: "semifinal" })
      );
      const id = (first as { created: number }).created;
      await proxy.env.DB.prepare(
        "UPDATE matches SET updated_at = '2026-12-11T10:00:00.000Z' WHERE id = ?"
      )
        .bind(id)
        .run();
      const seen = {
        expectedVersion: 1,
        expectedUpdatedAt: "2026-12-11T10:00:00.000Z",
        expectedNumber: 4,
      };
      await repository().delete({ tournamentSlug: "borrador", id, ...seen });
      const second = await repository().create(
        write({ sideA: 10, sideB: 20, scheduledAt: "2027-02-20T09:00" })
      );
      expect(second).toEqual({ created: id });

      const stale = {
        tournamentSlug: "borrador",
        id,
        ...seen,
        updatedBy: "u1",
      };
      await expect(
        repository().saveResult({
          ...stale,
          sets: [
            [12, 3],
            [12, 4],
          ],
          note: null,
          scoring,
        })
      ).resolves.toBe("not-editable");
      await expect(repository().clearResult(stale)).resolves.toBe(
        "not-editable"
      );
      expect(await resultRow(id)).toMatchObject({ sets: null, version: 1 });
    });

    it("never saves a result on a match with an empty side, or in a finished tournament", async () => {
      await expect(
        repository().saveResult({
          tournamentSlug: "borrador",
          id: 12,
          expectedVersion: 0,
          expectedUpdatedAt: null,
          expectedNumber: 3,
          sets: [
            [12, 3],
            [12, 4],
          ],
          note: null,
          scoring,
          updatedBy: "u1",
        })
      ).resolves.toBe("not-editable");
      await expect(
        repository().clearResult({
          tournamentSlug: "viejo",
          id: 40,
          expectedVersion: 0,
          expectedUpdatedAt: null,
          expectedNumber: 1,
          updatedBy: "u1",
        })
      ).resolves.toBe("not-editable");
      expect(await resultRow(12)).toMatchObject({ sets: null, version: 0 });
    });

    it("clears a result back to scheduled, keeping the match and its note, and unlocks its sides", async () => {
      await proxy.env.DB.prepare(
        "UPDATE matches SET note = 'x' WHERE id = 11"
      ).run();
      await expect(
        repository().clearResult({
          tournamentSlug: "borrador",
          id: 11,
          expectedVersion: 5,
          expectedUpdatedAt: null,
          expectedNumber: 1,
          updatedBy: "u3",
        })
      ).resolves.toBe("cleared");
      expect(await resultRow(11)).toMatchObject({
        sets: null,
        note: "x",
        version: 6,
        updated_by: "u3",
      });
      const tournaments = createD1TournamentAdminRepository(proxy.env.DB);
      // "Has results" (the scoring lock) reads `sets IS NOT NULL`: cleared
      // is NULL again, never an empty list.
      expect((await tournaments.get("borrador"))?.hasResults).toBe(false);

      // Sides can change again now that the result is gone.
      const cleared = await repository().get("borrador", 11);
      await expect(
        repository().update({
          ...write({ stageId: "grupo", zone: "A", sideA: 10 }),
          scheduledAt: "2027-02-13T18:30",
          id: 11,
          expectedVersion: cleared!.version,
          expectedUpdatedAt: cleared!.updatedAt,
          expectedNumber: 1,
        })
      ).resolves.toBe("updated");
    });

    it("refuses a result checked against a scoring the tournament no longer has", async () => {
      const save = (checkedAgainst: { bestOf: number; targets: number[] }) =>
        repository().saveResult({
          tournamentSlug: "borrador",
          id: 10,
          ...seen10,
          sets: [
            [12, 3],
            [12, 4],
          ],
          note: null,
          scoring: checkedAgainst,
          updatedBy: "u1",
        });
      // Someone changed the tournament to best of 1, to 9 games.
      await proxy.env.DB.prepare(
        `UPDATE tournaments SET scoring = '{"bestOf":1,"targets":[9]}' WHERE id = 1`
      ).run();
      await expect(save(scoring)).resolves.toBe("not-editable");
      expect(await resultRow(10)).toMatchObject({ sets: null, version: 3 });

      // Stored with other spacing and key order, it is still the same.
      await proxy.env.DB.prepare(
        `UPDATE tournaments SET scoring = '{ "targets": [12, 12, 7], "bestOf": 3 }' WHERE id = 1`
      ).run();
      await expect(save(scoring)).resolves.toBe("saved");
    });

    it("refuses to clear a result from a stale form", async () => {
      await expect(
        repository().clearResult({
          tournamentSlug: "borrador",
          id: 11,
          expectedVersion: 4,
          expectedUpdatedAt: null,
          expectedNumber: 1,
          updatedBy: "u1",
        })
      ).resolves.toBe("not-editable");
      expect(await resultRow(11)).toMatchObject({
        sets: "[[12,8],[12,10]]",
        version: 5,
      });
    });

    it("reads every match's list facts without names, in one query", async () => {
      const facts = await repository().facts("borrador");
      expect(facts.sort((a, b) => a.id - b.id)).toEqual([
        {
          id: 10,
          number: 2,
          categoryId: "tercera",
          scheduledAt: "2027-02-13T20:00",
          sets: null,
          ready: true,
        },
        {
          id: 11,
          number: 1,
          categoryId: "tercera",
          scheduledAt: "2027-02-13T18:30",
          sets: [
            [12, 8],
            [12, 10],
          ],
          ready: true,
        },
        {
          id: 12,
          number: 3,
          categoryId: "tercera",
          scheduledAt: null,
          sets: null,
          ready: false,
        },
      ]);
    });

    it("reads a corrupt stored result as no result, logging once per read with the count and ids only", async () => {
      const logs: string[] = [];
      const logged = createD1MatchAdminRepository(proxy.env.DB, message =>
        logs.push(message)
      );
      // The CHECK keeps it a JSON array, but not necessarily of pairs.
      await proxy.env.DB.prepare(
        "UPDATE matches SET sets = '[12,8]' WHERE id = 11"
      ).run();
      await proxy.env.DB.prepare(
        "UPDATE matches SET sets = '[[12,8,1]]' WHERE id = 10"
      ).run();

      expect((await logged.get("borrador", 11))?.sets).toBeNull();
      const listed = await logged.list("borrador");
      expect(listed.filter(m => m.sets === null).map(m => m.id)).toEqual([
        11, 10, 12,
      ]);
      await logged.facts("borrador");

      expect(logs).toEqual([
        "Matches admin: 1 match(es) with unreadable sets, read as no result (ids 11)",
        "Matches admin: 2 match(es) with unreadable sets, read as no result (ids 10, 11)",
        "Matches admin: 2 match(es) with unreadable sets, read as no result (ids 10, 11)",
      ]);
    });

    it("names at most ten unreadable matches in its one log line", async () => {
      const logs: string[] = [];
      const logged = createD1MatchAdminRepository(proxy.env.DB, message =>
        logs.push(message)
      );
      const ids = Array.from({ length: 12 }, (_, index) => 100 + index);
      await proxy.env.DB.prepare(
        `INSERT INTO matches (id, tournament_id, category_id, stage_id, zone, number, side_a_pair_id, side_b_pair_id, sets) VALUES ${ids
          .map(
            id => `(${id}, 1, 'tercera', 'grupo', 'A', ${id}, 10, 20, '[1]')`
          )
          .join(", ")}`
      ).run();

      await logged.facts("borrador");

      expect(logs).toEqual([
        "Matches admin: 12 match(es) with unreadable sets, read as no result (ids 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, …)",
      ]);
    });
  });
});
