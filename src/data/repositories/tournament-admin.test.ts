import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { DEFAULT_SCORING } from "../../domain/tournament-scoring";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1TournamentAdminRepository } from "./d1";

// Each test starts from the same tables, written with plain SQL (not through
// the repository under test): tournament 1 is finished with a result, 2 in
// progress, 3 a draft without results and 4 a draft with a result.
// Operator op-1 is assigned to 1, 2 and 3; op-2 to 3 only; op-3 to none.
const RESET = [
  "DELETE FROM tournament_operators",
  "DELETE FROM user",
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png'), ('villa-emilia', 'Villa Emilia', '/images/clubs/villa-emilia.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana-diaz', 'Ana Díaz'), (2, 'beto-paz', 'Beto Paz'), (3, 'caro-sosa', 'Caro Sosa'), (4, 'dani-gil', 'Dani Gil')",
  "INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES " +
    "(1, 'clausura-regatas-2026', 'Clausura · Regatas', 'regatas', 'finished', '{\"bestOf\":3,\"targets\":[12,12,7]}'), " +
    "(2, 'apertura-villa-emilia-2027', 'Apertura · Villa Emilia', 'villa-emilia', 'in_progress', '{\"bestOf\":3,\"targets\":[12,12,7]}'), " +
    "(3, 'clausura-regatas-2027', 'Clausura · Regatas', 'regatas', 'draft', '{\"bestOf\":1,\"targets\":[15]}'), " +
    "(4, 'otono-regatas-2027', 'Otoño · Regatas', 'regatas', 'draft', '{\"bestOf\":3,\"targets\":[12,12,7]}')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES " +
    "(10, 1, 'tercera', NULL, 1, 2), (11, 1, 'tercera', NULL, 3, 4), " +
    "(40, 4, 'tercera', NULL, 1, 2), (41, 4, 'tercera', NULL, 3, 4), " +
    "(30, 3, 'tercera', NULL, 1, 2), (31, 3, 'tercera', NULL, 3, 4)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES " +
    "(1, 'tercera', 'final', 1, '[[12,8],[12,10]]', 10, 11), " +
    "(4, 'tercera', 'final', 1, '[[12,8],[12,10]]', 40, 41), " +
    "(3, 'tercera', 'final', 1, NULL, 30, 31)",
  "INSERT INTO user (id, name, email, role) VALUES " +
    "('op-1', 'Operadora Uno', 'op1@example.com', 'user'), " +
    "('op-2', 'Operador Dos', 'op2@example.com', 'user'), " +
    "('op-3', 'Operadora Tres', 'op3@example.com', 'user')",
  "INSERT INTO tournament_operators (tournament_id, user_id) VALUES " +
    "(1, 'op-1'), (2, 'op-1'), (3, 'op-1'), (3, 'op-2')",
];

describe("D1 TournamentAdminRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const repository = () => createD1TournamentAdminRepository(proxy.env.DB);

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("lists every tournament, newest first, with its club and status", async () => {
    await expect(repository().list()).resolves.toEqual([
      {
        slug: "otono-regatas-2027",
        name: "Otoño · Regatas",
        clubId: "regatas",
        clubName: "Regatas",
        status: "draft",
        delayMinutes: null,
        notice: null,
      },
      {
        slug: "clausura-regatas-2027",
        name: "Clausura · Regatas",
        clubId: "regatas",
        clubName: "Regatas",
        status: "draft",
        delayMinutes: null,
        notice: null,
      },
      {
        slug: "apertura-villa-emilia-2027",
        name: "Apertura · Villa Emilia",
        clubId: "villa-emilia",
        clubName: "Villa Emilia",
        status: "in_progress",
        delayMinutes: null,
        notice: null,
      },
      {
        slug: "clausura-regatas-2026",
        name: "Clausura · Regatas",
        clubId: "regatas",
        clubName: "Regatas",
        status: "finished",
        delayMinutes: null,
        notice: null,
      },
    ]);
  });

  it("reads a tournament with its scoring and whether it has results", async () => {
    await expect(repository().get("clausura-regatas-2027")).resolves.toEqual({
      slug: "clausura-regatas-2027",
      name: "Clausura · Regatas",
      clubId: "regatas",
      clubName: "Regatas",
      status: "draft",
      scoring: { bestOf: 1, targets: [15] },
      hasResults: false,
      operatorIds: expect.arrayContaining(["op-1", "op-2"]),
      delayMinutes: null,
      notice: null,
      noticeUpdatedAt: null,
    });
    await expect(repository().get("otono-regatas-2027")).resolves.toMatchObject(
      { hasResults: true, operatorIds: [] }
    );
    await expect(repository().get("no-existe")).resolves.toBeUndefined();
  });

  describe("delay and notice (issue 27)", () => {
    const IN_PROGRESS = "apertura-villa-emilia-2027";
    const live = (slug: string) =>
      repository()
        .get(slug)
        .then(found => ({
          delayMinutes: found?.delayMinutes,
          notice: found?.notice,
          noticeUpdatedAt: found?.noticeUpdatedAt,
        }));

    it("sets the delay and the notice of the tournament in progress, and reads them back", async () => {
      await expect(
        repository().updateLiveStatus({
          slug: IN_PROGRESS,
          delayMinutes: 20,
          notice: "Cancha 2 sin luz",
          noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
        })
      ).resolves.toBe("updated");

      await expect(live(IN_PROGRESS)).resolves.toEqual({
        delayMinutes: 20,
        notice: "Cancha 2 sin luz",
        noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
      });
    });

    it("clears both with null", async () => {
      await proxy.env.DB.prepare(
        "UPDATE tournaments SET delay_minutes = 20, notice = 'Llueve', notice_updated_at = '2026-12-15T10:00:00.000Z' WHERE id = 2"
      ).run();

      await expect(
        repository().updateLiveStatus({
          slug: IN_PROGRESS,
          delayMinutes: null,
          notice: null,
          noticeUpdatedAt: null,
        })
      ).resolves.toBe("updated");

      await expect(live(IN_PROGRESS)).resolves.toEqual({
        delayMinutes: null,
        notice: null,
        noticeUpdatedAt: null,
      });
    });

    it("clears the notice and its time, keeping the delay", async () => {
      await proxy.env.DB.prepare(
        "UPDATE tournaments SET delay_minutes = 20, notice = 'Llueve', notice_updated_at = '2026-12-15T10:00:00.000Z' WHERE id = 2"
      ).run();

      await expect(repository().clearNotice(IN_PROGRESS)).resolves.toBe(
        "cleared"
      );

      await expect(live(IN_PROGRESS)).resolves.toEqual({
        delayMinutes: 20,
        notice: null,
        noticeUpdatedAt: null,
      });
    });

    it.each([
      ["a draft", "clausura-regatas-2027"],
      ["a finished tournament", "clausura-regatas-2026"],
      ["an unknown slug", "no-existe"],
    ])("writes nothing to %s", async (_, slug) => {
      await expect(
        repository().updateLiveStatus({
          slug,
          delayMinutes: 20,
          notice: "Llueve",
          noticeUpdatedAt: "2026-12-17T18:40:00.000Z",
        })
      ).resolves.toBe("not-in-progress");
      await expect(repository().clearNotice(slug)).resolves.toBe(
        "not-in-progress"
      );

      const rows = await proxy.env.DB.prepare(
        "SELECT count(*) AS n FROM tournaments WHERE delay_minutes IS NOT NULL OR notice IS NOT NULL"
      ).first<{ n: number }>();
      expect(rows?.n).toBe(0);
    });
  });

  describe("operators (issue 26)", () => {
    const ids = async (slug: string) =>
      ((await repository().get(slug))?.operatorIds ?? []).sort();

    it("lists an operator's assigned tournaments in draft or in progress, never a finished one", async () => {
      const list = await repository().listAssignedTo("op-1");

      expect(list.map(t => [t.slug, t.status])).toEqual([
        ["clausura-regatas-2027", "draft"],
        ["apertura-villa-emilia-2027", "in_progress"],
      ]);
      expect(list[0]).toEqual({
        slug: "clausura-regatas-2027",
        name: "Clausura · Regatas",
        clubId: "regatas",
        clubName: "Regatas",
        status: "draft",
        delayMinutes: null,
        notice: null,
      });
      await expect(repository().listAssignedTo("op-3")).resolves.toEqual([]);
      await expect(repository().listAssignedTo("nadie")).resolves.toEqual([]);
    });

    it("assigns two operators to a tournament and removes one", async () => {
      await expect(
        repository().assignOperator({
          slug: "otono-regatas-2027",
          userId: "op-1",
        })
      ).resolves.toBe("assigned");
      await expect(
        repository().assignOperator({
          slug: "otono-regatas-2027",
          userId: "op-3",
        })
      ).resolves.toBe("assigned");
      expect(await ids("otono-regatas-2027")).toEqual(["op-1", "op-3"]);

      await expect(
        repository().removeOperator({
          slug: "otono-regatas-2027",
          userId: "op-1",
        })
      ).resolves.toBe("removed");
      expect(await ids("otono-regatas-2027")).toEqual(["op-3"]);
    });

    it("assigns an operator to several tournaments (many-to-many)", async () => {
      await repository().assignOperator({
        slug: "otono-regatas-2027",
        userId: "op-2",
      });

      expect(
        (await repository().listAssignedTo("op-2")).map(t => t.slug)
      ).toEqual(["otono-regatas-2027", "clausura-regatas-2027"]);
    });

    it("never writes a second row for the same operator: assigning again is a no-op", async () => {
      await expect(
        repository().assignOperator({
          slug: "clausura-regatas-2027",
          userId: "op-1",
        })
      ).resolves.toBe("not-assigned");

      const { results } = await proxy.env.DB.prepare(
        "SELECT count(*) AS n FROM tournament_operators WHERE tournament_id = 3 AND user_id = 'op-1'"
      ).all<{ n: number }>();
      expect(results[0]?.n).toBe(1);
    });

    it("refuses a duplicate row in the table itself (composite primary key)", async () => {
      await expect(
        proxy.env.DB.prepare(
          "INSERT INTO tournament_operators (tournament_id, user_id) VALUES (3, 'op-1')"
        ).run()
      ).rejects.toThrow(/UNIQUE constraint failed/);
    });

    it("refuses an id that is not a user (foreign key) as an unknown operator, writing nothing", async () => {
      await expect(
        repository().assignOperator({
          slug: "otono-regatas-2027",
          userId: "no-existe",
        })
      ).resolves.toBe("unknown-operator");
      expect(await ids("otono-regatas-2027")).toEqual([]);
    });

    it("neither assigns nor removes in a finished tournament (the row stays for history)", async () => {
      await expect(
        repository().assignOperator({
          slug: "clausura-regatas-2026",
          userId: "op-2",
        })
      ).resolves.toBe("not-assigned");
      await expect(
        repository().removeOperator({
          slug: "clausura-regatas-2026",
          userId: "op-1",
        })
      ).resolves.toBe("not-removed");
      expect(await ids("clausura-regatas-2026")).toEqual(["op-1"]);
    });

    it("removes nothing for an operator who is not assigned or a slug that does not exist", async () => {
      await expect(
        repository().removeOperator({
          slug: "clausura-regatas-2027",
          userId: "op-3",
        })
      ).resolves.toBe("not-removed");
      await expect(
        repository().assignOperator({ slug: "no-existe", userId: "op-3" })
      ).resolves.toBe("not-assigned");
    });

    it("reads the assignment through an index, never by scanning the table", async () => {
      const plan = async (query: string) =>
        (
          await proxy.env.DB.prepare(`EXPLAIN QUERY PLAN ${query}`).all<{
            detail: string;
          }>()
        ).results
          .map(row => row.detail)
          .join("\n");

      // The tournament's own check, as `get` reads it.
      expect(
        await plan(
          "SELECT json_group_array(user_id) FROM tournament_operators WHERE tournament_id = 3"
        )
      ).toMatch(
        /SEARCH tournament_operators USING (COVERING )?INDEX sqlite_autoindex_tournament_operators_1/
      );
      // An operator's list.
      expect(
        await plan(
          "SELECT tournament_id FROM tournament_operators WHERE user_id = 'op-1'"
        )
      ).toMatch(
        /SEARCH tournament_operators USING (COVERING )?INDEX tournament_operators_user_id_idx/
      );
    });

    it("has no expires_at column", async () => {
      const { results } = await proxy.env.DB.prepare(
        "SELECT name FROM pragma_table_info('tournament_operators') ORDER BY cid"
      ).all<{ name: string }>();

      expect(results.map(row => row.name)).toEqual([
        "tournament_id",
        "user_id",
      ]);
    });
  });

  it("reads a stored scoring that is not valid as no scoring", async () => {
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET scoring = '{\"bestOf\":3}' WHERE id = 3"
    ).run();

    await expect(
      repository().get("clausura-regatas-2027")
    ).resolves.toMatchObject({ scoring: undefined });
  });

  it("creates a draft with its scoring, and refuses a slug that exists", async () => {
    await expect(
      repository().create({
        slug: "apertura-regatas-2028",
        name: "Apertura · Regatas",
        clubId: "regatas",
        scoring: DEFAULT_SCORING,
      })
    ).resolves.toBe("created");
    await expect(repository().get("apertura-regatas-2028")).resolves.toEqual({
      slug: "apertura-regatas-2028",
      name: "Apertura · Regatas",
      clubId: "regatas",
      clubName: "Regatas",
      status: "draft",
      scoring: DEFAULT_SCORING,
      hasResults: false,
      operatorIds: [],
      delayMinutes: null,
      notice: null,
      noticeUpdatedAt: null,
    });
    const stored = await proxy.env.DB.prepare(
      "SELECT scoring FROM tournaments WHERE slug = 'apertura-regatas-2028'"
    ).first<{ scoring: string }>();
    expect(stored?.scoring).toBe('{"bestOf":3,"targets":[12,12,7]}');

    await expect(
      repository().create({
        slug: "clausura-regatas-2026",
        name: "Otro",
        clubId: "villa-emilia",
        scoring: DEFAULT_SCORING,
      })
    ).resolves.toBe("duplicate");
    await expect(
      repository().get("clausura-regatas-2026")
    ).resolves.toMatchObject({
      name: "Clausura · Regatas",
      status: "finished",
    });
  });

  it("lists every slug", async () => {
    await expect(
      repository()
        .slugs()
        .then(slugs => slugs.sort())
    ).resolves.toEqual([
      "apertura-villa-emilia-2027",
      "clausura-regatas-2026",
      "clausura-regatas-2027",
      "otono-regatas-2027",
    ]);
  });

  it.each(["clausura-regatas-2027", "apertura-villa-emilia-2027"])(
    "changes the name and club of %s, keeping its slug",
    async slug => {
      await expect(
        repository().updateDetails({
          slug,
          name: "Nuevo nombre",
          clubId: "villa-emilia",
        })
      ).resolves.toBe("updated");
      await expect(repository().get(slug)).resolves.toMatchObject({
        slug,
        name: "Nuevo nombre",
        clubId: "villa-emilia",
        clubName: "Villa Emilia",
      });
    }
  );

  it.each(["clausura-regatas-2026", "no-existe"])(
    "does not change the name of %s (finished, or unknown)",
    async slug => {
      await expect(
        repository().updateDetails({ slug, name: "Otro", clubId: "regatas" })
      ).resolves.toBe("not-editable");
      await expect(
        repository().get("clausura-regatas-2026")
      ).resolves.toMatchObject({ name: "Clausura · Regatas" });
    }
  );

  const update = (
    slug: string,
    scoring: { bestOf: number; targets: number[] },
    expectedResults = 0
  ) =>
    repository().updateScoring({
      slug,
      scoring,
      expectedResults,
      updatedBy: "u1",
    });

  const matchesOf = async (tournamentId: number) =>
    (
      await proxy.env.DB.prepare(
        "SELECT sets, version, updated_by AS updatedBy, updated_at AS updatedAt FROM matches WHERE tournament_id = ? ORDER BY number"
      )
        .bind(tournamentId)
        .all<{
          sets: string | null;
          version: number;
          updatedBy: string | null;
          updatedAt: string | null;
        }>()
    ).results;

  it("changes the scoring of a draft without results", async () => {
    await expect(
      update("clausura-regatas-2027", DEFAULT_SCORING)
    ).resolves.toEqual({ deleted: 0 });
    await expect(
      repository().get("clausura-regatas-2027")
    ).resolves.toMatchObject({ scoring: DEFAULT_SCORING });
  });

  it("changes the scoring of a draft with results and deletes every result in the same write", async () => {
    await proxy.env.DB.prepare(
      "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES (4, 'tercera', 'semifinal', 2, '[[12,3],[12,4]]', 40, 41), (4, 'tercera', 'cuartos', 3, NULL, 40, 41)"
    ).run();
    const scoring = { bestOf: 1, targets: [21] };

    await expect(update("otono-regatas-2027", scoring, 2)).resolves.toEqual({
      deleted: 2,
    });

    await expect(repository().get("otono-regatas-2027")).resolves.toMatchObject(
      { scoring, hasResults: false }
    );
    const rows = await matchesOf(4);
    expect(rows.map(row => [row.sets, row.version, row.updatedBy])).toEqual([
      [null, 1, "u1"],
      [null, 1, "u1"],
      // A match without a result is left as it was.
      [null, 0, null],
    ]);
    expect(rows[0].updatedAt).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
    );
    // Another tournament's result is untouched.
    expect((await matchesOf(1))[0].sets).toBe("[[12,8],[12,10]]");
  });

  it("changes the scoring and deletes nothing when the confirmed results are already gone (expected 2, actual 0)", async () => {
    await proxy.env.DB.prepare(
      "UPDATE matches SET sets = NULL WHERE tournament_id = 4"
    ).run();
    const scoring = { bestOf: 1, targets: [21] };

    await expect(update("otono-regatas-2027", scoring, 2)).resolves.toEqual({
      deleted: 0,
    });
    await expect(repository().get("otono-regatas-2027")).resolves.toMatchObject(
      { scoring, hasResults: false }
    );
  });

  it.each([
    ["without the confirmation", 0],
    ["with a stale count (a result was loaded meanwhile)", 2],
  ])(
    "changes nothing in a draft with results %s",
    async (_, expectedResults) => {
      await expect(
        update(
          "otono-regatas-2027",
          { bestOf: 1, targets: [21] },
          expectedResults
        )
      ).resolves.toBe("not-editable");
      await expect(
        repository().get("otono-regatas-2027")
      ).resolves.toMatchObject({
        scoring: DEFAULT_SCORING,
        hasResults: true,
      });
      expect((await matchesOf(4))[0]).toMatchObject({
        sets: "[[12,8],[12,10]]",
        version: 0,
      });
    }
  );

  it.each([
    ["a tournament in progress", "apertura-villa-emilia-2027"],
    ["a finished tournament", "clausura-regatas-2026"],
    ["an unknown tournament", "no-existe"],
  ])("does not change the scoring of %s", async (_, slug) => {
    const scoring = { bestOf: 1, targets: [21] };

    await expect(update(slug, scoring, 1)).resolves.toBe("not-editable");
    const rows = await proxy.env.DB.prepare(
      "SELECT scoring FROM tournaments WHERE scoring LIKE '%21%'"
    ).all();
    expect(rows.results).toEqual([]);
    expect((await matchesOf(1))[0].sets).toBe("[[12,8],[12,10]]");
  });

  describe("lifecycle", () => {
    const statusOf = async (slug: string) =>
      (await proxy.env.DB.prepare(
        "SELECT status, delay_minutes AS delay, notice, notice_updated_at AS noticeAt FROM tournaments WHERE slug = ?"
      )
        .bind(slug)
        .first<{
          status: string;
          delay: number | null;
          notice: string | null;
          noticeAt: string | null;
        }>())!;
    const run = (sql: string) => proxy.env.DB.prepare(sql).run();

    it("reads the tournament in progress", async () => {
      await expect(repository().inProgress()).resolves.toEqual({
        slug: "apertura-villa-emilia-2027",
        name: "Apertura · Villa Emilia",
      });
      await run("UPDATE tournaments SET status = 'draft' WHERE id = 2");
      await expect(repository().inProgress()).resolves.toBeUndefined();
    });

    it("starts a draft with pairs and matches", async () => {
      await run("UPDATE tournaments SET status = 'draft' WHERE id = 2");

      await expect(repository().start("clausura-regatas-2027")).resolves.toBe(
        "started"
      );
      expect((await statusOf("clausura-regatas-2027")).status).toBe(
        "in_progress"
      );
    });

    it.each([
      ["without matches", "DELETE FROM matches WHERE tournament_id = 3"],
      [
        "without pairs",
        "DELETE FROM matches WHERE tournament_id = 3; DELETE FROM pairs WHERE tournament_id = 3",
      ],
    ])("does not start a draft %s", async (_, statements) => {
      await run("UPDATE tournaments SET status = 'draft' WHERE id = 2");
      for (const statement of statements.split("; ")) await run(statement);

      await expect(repository().start("clausura-regatas-2027")).resolves.toBe(
        "not-startable"
      );
      expect((await statusOf("clausura-regatas-2027")).status).toBe("draft");
    });

    it.each([
      ["in progress", "apertura-villa-emilia-2027"],
      ["finished", "clausura-regatas-2026"],
      ["unknown", "no-existe"],
    ])("does not start a tournament %s", async (_, slug) => {
      await expect(repository().start(slug)).resolves.toBe("not-startable");
    });

    it("answers busy when the one-in-progress index refuses the start", async () => {
      // Tournament 2 is in progress: the start that lost the race.
      await expect(repository().start("clausura-regatas-2027")).resolves.toBe(
        "busy"
      );
      expect((await statusOf("clausura-regatas-2027")).status).toBe("draft");
    });

    it("answers busy to a second draft's start once the first started", async () => {
      await run("UPDATE tournaments SET status = 'draft' WHERE id = 2");
      await run("DELETE FROM matches WHERE tournament_id = 4");
      await run(
        "INSERT INTO matches (tournament_id, category_id, stage_id, number, side_a_pair_id, side_b_pair_id) VALUES (4, 'tercera', 'final', 1, 40, 41)"
      );

      const outcomes = await Promise.all([
        repository().start("clausura-regatas-2027"),
        repository().start("otono-regatas-2027"),
      ]);

      expect([...outcomes].sort()).toEqual(["busy", "started"]);
    });

    describe("finish", () => {
      beforeEach(async () => {
        // Tournament 2 in progress with a played final, a delay and a notice.
        await run(
          "UPDATE tournaments SET delay_minutes = 20, notice = 'Llueve', notice_updated_at = '2026-12-15T10:00:00.000Z' WHERE id = 2"
        );
        await run(
          "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (20, 2, 'tercera', NULL, 1, 2), (21, 2, 'tercera', NULL, 3, 4)"
        );
        await run(
          "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES (2, 'tercera', 'final', 1, '[[12,8],[12,10]]', 20, 21)"
        );
      });

      it("finishes a complete tournament and clears its delay and notice", async () => {
        await expect(
          repository().finish("apertura-villa-emilia-2027")
        ).resolves.toBe("finished");
        expect(await statusOf("apertura-villa-emilia-2027")).toEqual({
          status: "finished",
          delay: null,
          notice: null,
          noticeAt: null,
        });
      });

      it.each([
        [
          "a match without a result",
          "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES (2, 'tercera', 'semifinal', 2, NULL, 20, 21)",
        ],
        [
          "a category of the pairs without a final",
          "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (22, 2, 'cuarta', NULL, 1, 3)",
        ],
        [
          "no pairs and no matches (empty)",
          "DELETE FROM matches WHERE tournament_id = 2; DELETE FROM pairs WHERE tournament_id = 2",
        ],
      ])("does not finish a tournament with %s", async (_, statements) => {
        for (const statement of statements.split("; ")) await run(statement);

        await expect(
          repository().finish("apertura-villa-emilia-2027")
        ).resolves.toBe("not-finishable");
        expect(await statusOf("apertura-villa-emilia-2027")).toMatchObject({
          status: "in_progress",
          delay: 20,
          notice: "Llueve",
        });
      });

      it.each([
        ["a draft", "clausura-regatas-2027"],
        ["a finished tournament", "clausura-regatas-2026"],
      ])("does not finish %s", async (_, slug) => {
        const before = await statusOf(slug);
        await expect(repository().finish(slug)).resolves.toBe("not-finishable");
        expect(await statusOf(slug)).toEqual(before);
      });
    });

    it("sends a tournament in progress back to draft, keeping its results and clearing its delay and notice", async () => {
      await run(
        "UPDATE tournaments SET delay_minutes = 20, notice = 'Llueve', notice_updated_at = '2026-12-15T10:00:00.000Z' WHERE id = 2"
      );
      await run(
        "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (20, 2, 'tercera', NULL, 1, 2), (21, 2, 'tercera', NULL, 3, 4)"
      );
      await run(
        "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES (2, 'tercera', 'final', 1, '[[12,8],[12,10]]', 20, 21)"
      );

      await expect(
        repository().returnToDraft("apertura-villa-emilia-2027")
      ).resolves.toBe("returned");
      expect(await statusOf("apertura-villa-emilia-2027")).toEqual({
        status: "draft",
        delay: null,
        notice: null,
        noticeAt: null,
      });
      expect((await matchesOf(2))[0]).toMatchObject({
        sets: "[[12,8],[12,10]]",
        version: 0,
      });
    });

    it.each([
      ["a draft", "clausura-regatas-2027", "draft"],
      ["a finished tournament", "clausura-regatas-2026", "finished"],
    ])("does not send %s back to draft", async (_, slug, status) => {
      await expect(repository().returnToDraft(slug)).resolves.toBe(
        "not-in-progress"
      );
      expect((await statusOf(slug)).status).toBe(status);
    });
  });
});
