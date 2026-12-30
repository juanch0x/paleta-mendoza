import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import type { TournamentKind } from "../../domain/tournament-kind";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1ArchivedTournamentRepository,
  createD1MatchAdminRepository,
  createD1PairAdminRepository,
  createD1TournamentAdminRepository,
} from "./d1";
import { createD1EventoAdminRepository } from "./d1-eventos";
import type { TournamentAdminRepository, TournamentLifecycle } from "./types";

// The lifecycle (issue 25), the delay and notice (issue 27) and the
// finished-edit stamp (issue 30), shared by both kinds (issue 39), run on a
// local D1 for each: the same hand-written statements over `tournaments`
// or `unofficial_tournaments` (KIND_TABLES). Each kind has the same shape
// of data:
//
// - "lista" (id 1), a draft ready to start: two pairs in category A and
//   one in B; A's final with a result, B's final without one.
// - "vacia" (id 2), a draft with a pair and no match.
// - "en-juego" (id 3), in progress with a delay and a notice.
// - "terminado" (id 4), finished: three pairs, a final with a result and a
//   semifinal without one.
// - "sin-parejas" (id 5), a draft with a final and no pair (a match with a
//   result needs its sides: `*_sets_need_sides`).
//
// An evento's categories are its own, each with its scoring: A to 21 in
// one set, B best of 3 to 12, 12, 7. The federation's are the official
// "tercera" and "cuarta", under the tournament's one scoring.

const A21 = '{"bestOf":1,"targets":[21]}';
const B3 = '{"bestOf":3,"targets":[12,12,7]}';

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
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana', 'Ana'), (2, 'beto', 'Beto'), (3, 'caro', 'Caro'), (4, 'dani', 'Dani'), (5, 'eva', 'Eva'), (6, 'fede', 'Fede'), (7, 'gabi', 'Gabi'), (8, 'hugo', 'Hugo')",
  // Federation.
  "INSERT INTO tournaments (id, slug, name, club_id, status, scoring, delay_minutes, notice, notice_updated_at) VALUES " +
    `(1, 'lista', 'Lista', 'regatas', 'draft', '${B3}', NULL, NULL, NULL), ` +
    `(2, 'vacia', 'Vacía', 'regatas', 'draft', '${B3}', NULL, NULL, NULL), ` +
    `(3, 'en-juego', 'En juego', 'regatas', 'in_progress', '${B3}', 20, 'Cancha 2 sin luz', '2026-12-18T18:00:00.000Z'), ` +
    `(4, 'terminado', 'Terminado', 'regatas', 'finished', '${B3}', NULL, NULL, NULL), ` +
    `(5, 'sin-parejas', 'Sin parejas', 'regatas', 'draft', '${B3}', NULL, NULL, NULL)`,
  "INSERT INTO pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES " +
    "(10, 1, 'tercera', 1, 2), (11, 1, 'tercera', 3, 4), (12, 1, 'cuarta', 5, 6), (13, 1, 'cuarta', 1, 3), " +
    "(20, 2, 'tercera', 1, 2), (30, 3, 'tercera', 1, 2), (31, 3, 'tercera', 3, 4), " +
    "(40, 4, 'tercera', 1, 2), (41, 4, 'tercera', 3, 4), (42, 4, 'tercera', 5, 6)",
  "INSERT INTO matches (id, tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id, version) VALUES " +
    "(1, 1, 'tercera', 'final', 1, '[[12,3],[12,4]]', 10, 11, 1), " +
    "(2, 1, 'cuarta', 'final', 2, NULL, 12, NULL, 1), " +
    "(3, 3, 'tercera', 'final', 1, '[[12,3],[12,4]]', 30, 31, 1), " +
    "(4, 4, 'tercera', 'final', 1, '[[12,3],[12,4]]', 40, 41, 1), " +
    "(5, 5, 'tercera', 'final', 1, NULL, NULL, NULL, 1), " +
    "(6, 4, 'tercera', 'semifinal', 2, NULL, 40, 41, 1)",
  // Eventos.
  "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status, delay_minutes, notice, notice_updated_at) VALUES " +
    "(1, 'lista', 'Lista', 'regatas', 'draft', NULL, NULL, NULL), " +
    "(2, 'vacia', 'Vacía', 'regatas', 'draft', NULL, NULL, NULL), " +
    "(3, 'en-juego', 'En juego', 'regatas', 'in_progress', 20, 'Cancha 2 sin luz', '2026-12-18T18:00:00.000Z'), " +
    "(4, 'terminado', 'Terminado', 'regatas', 'finished', NULL, NULL, NULL), " +
    "(5, 'sin-parejas', 'Sin parejas', 'regatas', 'draft', NULL, NULL, NULL)",
  "INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES " +
    `(100, 1, 'Núcleo A', '${A21}', 1), (101, 1, 'Núcleo B', '${B3}', 2), ` +
    `(200, 2, 'Goma', '${A21}', 1), (300, 3, 'Goma', '${A21}', 1), (400, 4, 'Goma', '${A21}', 1), (401, 4, 'Paleta', '${A21}', 2), (500, 5, 'Goma', '${A21}', 1)`,
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES " +
    "(10, 1, 100, 1, 2), (11, 1, 100, 3, 4), (12, 1, 101, 5, 6), (13, 1, 101, 1, 3), " +
    "(20, 2, 200, 1, 2), (30, 3, 300, 1, 2), (31, 3, 300, 3, 4), " +
    "(40, 4, 400, 1, 2), (41, 4, 400, 3, 4), (42, 4, 400, 5, 6)",
  "INSERT INTO unofficial_matches (id, tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id, version) VALUES " +
    "(1, 1, 100, 'final', 1, '[[21,3]]', 10, 11, 1), " +
    "(2, 1, 101, 'final', 2, NULL, 12, NULL, 1), " +
    "(3, 3, 300, 'final', 1, '[[21,3]]', 30, 31, 1), " +
    "(4, 4, 400, 'final', 1, '[[21,3]]', 40, 41, 1), " +
    "(5, 5, 500, 'final', 1, NULL, NULL, NULL, 1), " +
    "(6, 4, 400, 'semifinal', 2, NULL, 40, 41, 1)",
];

/** Per kind: its tables, category B, a result valid in B, and its store. */
const KINDS: {
  kind: TournamentKind;
  tournaments: string;
  pairs: string;
  matches: string;
  /** Another category of "terminado", as SQL. */
  other: string;
  /** Category A of "lista" and "terminado", as the stores take it. */
  a: string;
  /** A result of category A under its scoring. */
  setsA: [number, number][];
  store: (
    database: D1Database
  ) => TournamentLifecycle & Pick<TournamentAdminRepository, "list">;
}[] = [
  {
    kind: "federation",
    tournaments: "tournaments",
    pairs: "pairs",
    matches: "matches",
    other: "'cuarta'",
    a: "tercera",
    setsA: [
      [12, 5],
      [12, 6],
    ],
    store: createD1TournamentAdminRepository,
  },
  {
    kind: "evento",
    tournaments: "unofficial_tournaments",
    pairs: "unofficial_pairs",
    matches: "unofficial_matches",
    other: "401",
    a: "400",
    setsA: [[21, 15]],
    store: createD1EventoAdminRepository,
  },
];

describe.each(KINDS)("the lifecycle statements on a $kind", k => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const store = () => k.store(proxy.env.DB);
  const matches = () =>
    createD1MatchAdminRepository(proxy.env.DB, () => {}, k.kind);
  const run = (sql: string) => proxy.env.DB.prepare(sql).run();
  const row = async (slug: string) =>
    proxy.env.DB.prepare(
      `SELECT status, delay_minutes AS delay, notice, notice_updated_at AS at FROM ${k.tournaments} WHERE slug = ?`
    )
      .bind(slug)
      .first<{
        status: string;
        delay: number | null;
        notice: string | null;
        at: string | null;
      }>();
  const setsOf = async (id: number) =>
    (
      await proxy.env.DB.prepare(`SELECT sets FROM ${k.matches} WHERE id = ?`)
        .bind(id)
        .first<{ sets: string | null }>()
    )?.sets;
  /** Every row of the kind's tables, to pin that a refusal wrote nothing. */
  const snapshot = async () =>
    Promise.all(
      [k.tournaments, k.pairs, k.matches].map(
        async table =>
          (
            await proxy.env.DB.prepare(
              `SELECT * FROM ${table} ORDER BY id`
            ).all()
          ).results
      )
    );
  /**
   * The federation allows one tournament in progress (its index): "en-juego"
   * steps aside before "lista" starts. An evento needs nothing.
   */
  const freeSlot = () =>
    k.kind === "federation"
      ? run("UPDATE tournaments SET status = 'draft' WHERE id = 3")
      : Promise.resolve();
  /** Makes `id` the kind's only tournament in progress. */
  const onlyInProgress = async (id: number) => {
    await run(
      `UPDATE ${k.tournaments} SET status = 'draft' WHERE status = 'in_progress'`
    );
    await run(
      `UPDATE ${k.tournaments} SET status = 'in_progress' WHERE id = ${id}`
    );
  };
  const fillB = () =>
    run(
      `UPDATE ${k.matches} SET side_b_pair_id = 13, sets = '[[12,1],[12,2]]' WHERE id = 2`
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

  describe("start", () => {
    it("starts a draft with a pair and a match", async () => {
      await freeSlot();
      await expect(store().start("lista")).resolves.toBe("started");
      expect((await row("lista"))?.status).toBe("in_progress");
    });

    it("refuses a draft with no match, one in progress, a finished one and an unknown slug, writing nothing", async () => {
      const before = await snapshot();
      for (const slug of ["vacia", "en-juego", "terminado", "nada"]) {
        await expect(store().start(slug)).resolves.toBe("not-startable");
      }
      expect(await snapshot()).toEqual(before);
    });

    it("refuses a draft with a pair and no match", async () => {
      await freeSlot();
      await expect(store().start("vacia")).resolves.toBe("not-startable");
      expect((await row("vacia"))?.status).toBe("draft");
    });

    it("refuses a draft with a match and no pair", async () => {
      await freeSlot();
      await expect(store().start("sin-parejas")).resolves.toBe("not-startable");
      expect((await row("sin-parejas"))?.status).toBe("draft");
    });

    it("is a no-op the second time", async () => {
      await freeSlot();
      await store().start("lista");
      await expect(store().start("lista")).resolves.toBe("not-startable");
      expect((await row("lista"))?.status).toBe("in_progress");
    });

    if (k.kind === "evento") {
      it("starts while another evento and a torneo are in progress (no one-in-progress rule)", async () => {
        expect((await row("en-juego"))?.status).toBe("in_progress");
        const torneo = await proxy.env.DB.prepare(
          "SELECT count(*) AS n FROM tournaments WHERE status = 'in_progress'"
        ).first<{ n: number }>();
        expect(torneo?.n).toBe(1);

        await expect(store().start("lista")).resolves.toBe("started");
        await expect(store().start("vacia")).resolves.toBe("not-startable");
        const count = await proxy.env.DB.prepare(
          "SELECT count(*) AS n FROM unofficial_tournaments WHERE status = 'in_progress'"
        ).first<{ n: number }>();
        expect(count?.n).toBe(2);
      });
    } else {
      it("says busy while another tournament is in progress (the federation's index)", async () => {
        await run("UPDATE tournaments SET status = 'draft' WHERE id = 3");
        await store().start("en-juego");
        await expect(store().start("lista")).resolves.toBe("busy");
        expect((await row("lista"))?.status).toBe("draft");
      });
    }
  });

  describe("finish", () => {
    beforeEach(async () => {
      await freeSlot();
      await run(
        `UPDATE ${k.tournaments} SET status = 'in_progress', delay_minutes = 10, notice = 'Hola', notice_updated_at = '2026-12-18T18:00:00.000Z' WHERE id = 1`
      );
    });

    it("refuses with a match without a result, writing nothing", async () => {
      const before = await snapshot();
      await expect(store().finish("lista")).resolves.toBe("not-finishable");
      expect(await snapshot()).toEqual(before);
    });

    it("refuses with a category of the pairs without a final", async () => {
      await fillB();
      await run(`UPDATE ${k.matches} SET stage_id = 'semifinal' WHERE id = 2`);
      await expect(store().finish("lista")).resolves.toBe("not-finishable");
      expect((await row("lista"))?.status).toBe("in_progress");
    });

    it("refuses one with pairs and no match", async () => {
      await onlyInProgress(2);
      await expect(store().finish("vacia")).resolves.toBe("not-finishable");
      expect((await row("vacia"))?.status).toBe("in_progress");
    });

    it("refuses one with a final and no pair", async () => {
      await onlyInProgress(5);
      await expect(store().finish("sin-parejas")).resolves.toBe(
        "not-finishable"
      );
      expect((await row("sin-parejas"))?.status).toBe("in_progress");
    });

    it("refuses when one of two categories has pairs and no match at all", async () => {
      await run(`DELETE FROM ${k.matches} WHERE id = 2`);
      await expect(store().finish("lista")).resolves.toBe("not-finishable");
      expect((await row("lista"))?.status).toBe("in_progress");
    });

    it("refuses two finals in one category (one added after the check), writing nothing", async () => {
      await fillB();
      await run(
        `INSERT INTO ${k.matches} (id, tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id, version) ` +
          `SELECT 7, 1, category_id, 'final', 3, sets, side_a_pair_id, side_b_pair_id, 1 FROM ${k.matches} WHERE id = 1`
      );
      const before = await snapshot();
      await expect(store().finish("lista")).resolves.toBe("not-finishable");
      expect(await snapshot()).toEqual(before);
    });

    it("finishes once every match has a result and every category a final, clearing the delay and the notice", async () => {
      await fillB();
      await expect(store().finish("lista")).resolves.toBe("finished");
      expect(await row("lista")).toEqual({
        status: "finished",
        delay: null,
        notice: null,
        at: null,
      });
      // The results stay.
      expect(await setsOf(1)).not.toBeNull();
    });

    it("refuses a draft and a finished one, and is a no-op the second time", async () => {
      await fillB();
      await expect(store().finish("vacia")).resolves.toBe("not-finishable");
      await expect(store().finish("terminado")).resolves.toBe("not-finishable");
      await store().finish("lista");
      await expect(store().finish("lista")).resolves.toBe("not-finishable");
    });
  });

  describe("back to draft", () => {
    it("sends one in progress back to draft, keeping its results and clearing the delay and the notice", async () => {
      await expect(store().returnToDraft("en-juego")).resolves.toBe("returned");
      expect(await row("en-juego")).toEqual({
        status: "draft",
        delay: null,
        notice: null,
        at: null,
      });
      expect(await setsOf(3)).not.toBeNull();
    });

    it("refuses a draft and a finished one", async () => {
      const before = await snapshot();
      await expect(store().returnToDraft("lista")).resolves.toBe(
        "not-in-progress"
      );
      await expect(store().returnToDraft("terminado")).resolves.toBe(
        "not-in-progress"
      );
      expect(await snapshot()).toEqual(before);
    });
  });

  describe("the delay and the notice", () => {
    const live = {
      slug: "en-juego",
      delayMinutes: 35,
      notice: "Se juega en la cancha 1",
      noticeUpdatedAt: "2026-12-18T19:00:00.000Z",
    };

    it("saves them only while in progress, on the tournament itself", async () => {
      await expect(store().updateLiveStatus(live)).resolves.toBe("updated");
      expect(await row("en-juego")).toEqual({
        status: "in_progress",
        delay: 35,
        notice: "Se juega en la cancha 1",
        at: "2026-12-18T19:00:00.000Z",
      });
      // The lists carry them too, for the panel's home.
      expect(
        (await store().list()).find(t => t.slug === "en-juego")
      ).toMatchObject({ delayMinutes: 35, notice: "Se juega en la cancha 1" });
      for (const slug of ["lista", "terminado", "nada"]) {
        await expect(store().updateLiveStatus({ ...live, slug })).resolves.toBe(
          "not-in-progress"
        );
      }
      expect((await row("lista"))?.delay).toBeNull();
      expect((await row("terminado"))?.notice).toBeNull();
    });

    it("clears the notice and keeps the delay, only while in progress", async () => {
      await expect(store().clearNotice("en-juego")).resolves.toBe("cleared");
      expect(await row("en-juego")).toEqual({
        status: "in_progress",
        delay: 20,
        notice: null,
        at: null,
      });
      await expect(store().clearNotice("lista")).resolves.toBe(
        "not-in-progress"
      );
    });

    it("writes nothing on the other kind's tournament of the same slug", async () => {
      await store().updateLiveStatus(live);
      const other =
        k.kind === "evento" ? "tournaments" : "unofficial_tournaments";
      const theirs = await proxy.env.DB.prepare(
        `SELECT delay_minutes AS delay FROM ${other} WHERE slug = 'en-juego'`
      ).first<{ delay: number }>();
      expect(theirs?.delay).toBe(20);
    });
  });

  describe("the finished-edit stamp", () => {
    const result = (finishedStamp?: string) => ({
      tournamentSlug: "terminado",
      id: 4,
      expectedVersion: 1,
      expectedUpdatedAt: null,
      expectedNumber: 1,
      sets: k.setsA,
      note: null,
      scoring:
        k.kind === "evento"
          ? { bestOf: 1, targets: [21] }
          : { bestOf: 3, targets: [12, 12, 7] },
      updatedBy: "u1",
      ...(finishedStamp !== undefined && { finishedStamp }),
    });

    it("reads the same stamp twice, and another after any match write or pair category change", async () => {
      const first = (await matches().finishedState("terminado"))!.stamp;
      expect((await matches().finishedState("terminado"))!.stamp).toBe(first);
      await run(
        `UPDATE ${k.matches} SET version = version + 1, updated_at = '2026-12-18T20:00:00.000Z' WHERE id = 4`
      );
      const second = (await matches().finishedState("terminado"))!.stamp;
      expect(second).not.toBe(first);
      await run(`UPDATE ${k.pairs} SET category_id = ${k.other} WHERE id = 42`);
      expect((await matches().finishedState("terminado"))!.stamp).not.toBe(
        second
      );
    });

    it("saves a corrected result with the fresh stamp, and it stays finished", async () => {
      const { stamp } = (await matches().finishedState("terminado"))!;
      await expect(matches().saveResult(result(stamp))).resolves.toBe("saved");
      expect(JSON.parse((await setsOf(4))!)).toEqual(k.setsA);
      expect((await row("terminado"))?.status).toBe("finished");
    });

    it("writes nothing without a stamp, with a stale one, or with one on a tournament that is not finished", async () => {
      const { stamp } = (await matches().finishedState("terminado"))!;
      const before = await setsOf(4);
      await expect(matches().saveResult(result())).resolves.not.toBe("saved");
      await expect(matches().saveResult(result(`${stamp}x`))).resolves.not.toBe(
        "saved"
      );
      expect(await setsOf(4)).toBe(before);

      await run(`UPDATE ${k.tournaments} SET status = 'draft' WHERE id = 4`);
      await expect(matches().saveResult(result(stamp))).resolves.not.toBe(
        "saved"
      );
      expect(await setsOf(4)).toBe(before);
    });

    const pairs = () => createD1PairAdminRepository(proxy.env.DB, k.kind);
    /** The semifinal of "terminado" (no result), moved to 20:00. */
    const semifinal = (finishedStamp: string) => ({
      tournamentSlug: "terminado",
      id: 6,
      categoryId: k.a,
      stageId: "semifinal",
      zone: null,
      scheduledAt: "2026-12-19T20:00",
      sideA: 40,
      sideB: 41,
      note: null,
      updatedBy: "u1",
      expectedVersion: 1,
      expectedUpdatedAt: null,
      expectedNumber: 2,
      finishedStamp,
    });
    const WRITES: [string, string, (stamp: string) => Promise<unknown>][] = [
      [
        "a pair added",
        "created",
        stamp =>
          pairs().create({
            tournamentSlug: "terminado",
            categoryId: k.a,
            zone: null,
            player1: "gabi",
            player2: "hugo",
            finishedStamp: stamp,
          }),
      ],
      [
        "a pair changed",
        "updated",
        stamp =>
          pairs().update({
            tournamentSlug: "terminado",
            id: 42,
            categoryId: k.a,
            zone: "B",
            player1: "eva",
            player2: "fede",
            finishedStamp: stamp,
          }),
      ],
      [
        "a match changed",
        "updated",
        stamp => matches().update(semifinal(stamp)),
      ],
      [
        "a match deleted",
        "deleted",
        stamp => {
          const { tournamentSlug, id, expectedVersion, expectedUpdatedAt } =
            semifinal(stamp);
          return matches().delete({
            tournamentSlug,
            id,
            expectedVersion,
            expectedUpdatedAt,
            expectedNumber: 2,
            finishedStamp: stamp,
          });
        },
      ],
    ];

    it.each(WRITES)(
      "refuses %s with a stale stamp, writing nothing",
      async (_, done, write) => {
        const { stamp } = (await matches().finishedState("terminado"))!;
        // Another tab saves a result after this one's check.
        await run(
          `UPDATE ${k.matches} SET version = version + 1, updated_at = '2026-12-18T21:00:00.000Z' WHERE id = 4`
        );
        const before = await snapshot();
        await expect(write(stamp)).resolves.not.toBe(done);
        expect(await snapshot()).toEqual(before);
      }
    );

    it.each(WRITES)(
      "lets %s through with the fresh stamp, and it stays finished",
      async (_, done, write) => {
        const { stamp } = (await matches().finishedState("terminado"))!;
        await expect(write(stamp)).resolves.toBe(done);
        expect((await row("terminado"))?.status).toBe("finished");
      }
    );

    it("never clears a result of a finished tournament", async () => {
      await expect(
        matches().clearResult({
          tournamentSlug: "terminado",
          id: 4,
          expectedVersion: 1,
          expectedUpdatedAt: null,
          expectedNumber: 1,
          updatedBy: "u1",
        })
      ).resolves.toBe("not-editable");
      expect(await setsOf(4)).not.toBeNull();
    });
  });
});

describe("the header's live dot (issue 28) and eventos", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("is never lit by an evento in progress: its read sees federation tournaments only", async () => {
    const dot = createD1ArchivedTournamentRepository(proxy.env.DB);
    await expect(dot.inProgress()).resolves.toMatchObject({ slug: "en-juego" });

    // Only eventos in progress: two of them, and no torneo.
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'draft' WHERE status = 'in_progress'"
    ).run();
    await createD1EventoAdminRepository(proxy.env.DB).start("lista");
    await expect(dot.inProgress()).resolves.toBeUndefined();
  });
});
