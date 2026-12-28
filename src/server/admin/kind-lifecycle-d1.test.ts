import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import {
  createD1MatchAdminRepository,
  createD1PairAdminRepository,
  createD1TournamentAdminRepository,
} from "../../data/repositories/d1";
import { createD1EventoAdminRepository } from "../../data/repositories/d1-eventos";
import type { TournamentKind } from "../../domain/tournament-kind";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { eventoAsTournament } from "./eventos";
import {
  finishTournamentPage,
  startTournamentPage,
  type LifecyclePageOptions,
} from "./tournament-lifecycle";
import type { Panel } from "./tournaments";

// The lifecycle handlers (issues 25 and 39) over the real stores of each
// kind on a local D1, not the fakes: a repeated start lands on the same
// notice, and a finish whose write finds the tournament no longer in
// progress (another tab sent it back to draft between the check and the
// write) says why, writing nothing.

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
  `INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES (1, 'copa', 'Copa', 'regatas', 'draft', '{"bestOf":3,"targets":[12,12,7]}')`,
  "INSERT INTO pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES (10, 1, 'tercera', 1, 2), (11, 1, 'tercera', 3, 4)",
  "INSERT INTO matches (id, tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id, version) VALUES (1, 1, 'tercera', 'final', 1, '[[12,3],[12,4]]', 10, 11, 1)",
  "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES (1, 'copa', 'Copa', 'regatas', 'draft')",
  `INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES (100, 1, 'Goma', '{"bestOf":1,"targets":[21]}', 1)`,
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES (10, 1, 100, 1, 2), (11, 1, 100, 3, 4)",
  "INSERT INTO unofficial_matches (id, tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id, version) VALUES (1, 1, 100, 'final', 1, '[[21,3]]', 10, 11, 1)",
];

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Admin", email: "admin@example.com", role: "admin" },
};

const KINDS: {
  kind: TournamentKind;
  table: string;
  path: string;
  word: string;
}[] = [
  {
    kind: "federation",
    table: "tournaments",
    path: "/admin/torneos/copa",
    word: "torneo",
  },
  {
    kind: "evento",
    table: "unofficial_tournaments",
    path: "/admin/eventos/copa",
    word: "evento",
  },
];

describe.each(KINDS)("the lifecycle handlers on a real $kind store", k => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const run = (sql: string) => proxy.env.DB.prepare(sql).run();
  const status = async () =>
    (
      await proxy.env.DB.prepare(
        `SELECT status FROM ${k.table} WHERE slug = 'copa'`
      ).first<{ status: string }>()
    )?.status;

  /**
   * The handler's options over the kind's real stores, as the routes build
   * them; `beforeFinish` runs just before the store's finish write.
   */
  const options = (
    beforeFinish: () => Promise<unknown> = async () => {}
  ): LifecyclePageOptions => {
    const db = proxy.env.DB;
    const store =
      k.kind === "federation"
        ? createD1TournamentAdminRepository(db)
        : createD1EventoAdminRepository(db);
    const get =
      k.kind === "federation"
        ? (slug: string) => createD1TournamentAdminRepository(db).get(slug)
        : async (slug: string) => {
            const evento = await createD1EventoAdminRepository(db).get(slug);
            return evento && eventoAsTournament(evento);
          };
    return {
      panel: admin,
      request: new Request(`https://paleta.example.com${k.path}/x`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "",
      }),
      slug: "copa",
      tournaments: {
        get,
        start: slug => store.start(slug),
        async finish(slug) {
          await beforeFinish();
          return store.finish(slug);
        },
        returnToDraft: slug => store.returnToDraft(slug),
        updateLiveStatus: live => store.updateLiveStatus(live),
        clearNotice: slug => store.clearNotice(slug),
        ...(k.kind === "federation" && {
          inProgress: () => createD1TournamentAdminRepository(db).inProgress(),
        }),
      },
      pairs: createD1PairAdminRepository(db, k.kind),
      matches: createD1MatchAdminRepository(db, () => {}, k.kind),
      log: () => {},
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

  it("starts it, and a repeated start lands on the same notice", async () => {
    for (let i = 0; i < 2; i++) {
      await expect(startTournamentPage(options())).resolves.toEqual({
        kind: "redirect",
        location: `${k.path}?empezado=1`,
      });
    }
    expect(await status()).toBe("in_progress");
  });

  it("says it is no longer in progress when another tab sent it back to draft between the check and the write", async () => {
    await run(`UPDATE ${k.table} SET status = 'in_progress' WHERE id = 1`);
    const result = await finishTournamentPage(
      options(() => run(`UPDATE ${k.table} SET status = 'draft' WHERE id = 1`))
    );
    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: {
        step: "refused",
        reason: `El ${k.word} no está en juego.`,
      },
    });
    expect(await status()).toBe("draft");
  });
});
