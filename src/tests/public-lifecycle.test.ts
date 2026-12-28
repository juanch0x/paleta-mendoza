import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import {
  createD1ArchivedTournamentRepository,
  createD1TournamentAdminRepository,
} from "../data/repositories/d1";
import { tournamentDataResponse } from "../server/public/tournament-api";
import { resolveTournamentShell } from "../server/public/tournaments";
import { createMigratedLocalD1 } from "./local-d1";

// The public side of the lifecycle (issue 25), through the real store: a
// draft is unknown to the public JSON, a started tournament is served with
// the short live cache, and one sent back to draft is unknown again.
const SETUP = [
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana-diaz', 'Ana Díaz'), (2, 'beto-paz', 'Beto Paz'), (3, 'caro-sosa', 'Caro Sosa'), (4, 'dani-gil', 'Dani Gil')",
  "INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES (1, 'apertura-regatas-2027', 'Apertura · Regatas', 'regatas', 'draft', '{\"bestOf\":3,\"targets\":[12,12,7]}')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (10, 1, 'tercera', NULL, 1, 2), (11, 1, 'tercera', NULL, 3, 4)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES (1, 'tercera', 'final', 1, NULL, 10, 11)",
];
const SLUG = "apertura-regatas-2027";

describe("the public tournament through its lifecycle", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const admin = () => createD1TournamentAdminRepository(proxy.env.DB);
  const sources = () => ({
    tournaments: createD1ArchivedTournamentRepository(proxy.env.DB),
  });

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    for (const sql of SETUP) await proxy.env.DB.prepare(sql).run();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("answers 404 for a draft, 200 with the live cache once started, and 404 again back in draft", async () => {
    expect((await tournamentDataResponse(sources(), SLUG)).status).toBe(404);

    await expect(admin().start(SLUG)).resolves.toBe("started");
    const started = await tournamentDataResponse(sources(), SLUG);
    expect(started.status).toBe(200);
    expect(started.headers.get("Cache-Control")).toBe("public, max-age=10");
    await expect(
      resolveTournamentShell(sources(), SLUG)
    ).resolves.toMatchObject({
      kind: "shell",
      summary: { slug: SLUG, inProgress: true },
    });

    await expect(admin().returnToDraft(SLUG)).resolves.toBe("returned");
    expect((await tournamentDataResponse(sources(), SLUG)).status).toBe(404);
    await expect(resolveTournamentShell(sources(), SLUG)).resolves.toEqual({
      kind: "not-found",
    });
  });
});
