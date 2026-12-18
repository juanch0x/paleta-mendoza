import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import {
  createD1ArchivedTournamentRepository,
  createD1PublicReads,
} from "../data/repositories/d1";
import { listTournamentPaths } from "../server/public/tournaments";
import {
  EVENTO_CLUB,
  EVENTO_PLAYERS_SQL,
  EVENTOS_SQL,
} from "./evento-fixtures";
import { createMigratedLocalD1 } from "./local-d1";

// Eventos never appear in or change a federation read (issue 34): `/torneos`
// and its tournament pages, the tournament sitemap, the live dot, stats,
// profiles and annual tables. The federation reads are taken before and
// after seeding eventos that share players (with official categories) and
// the club with a finished federation tournament, one of them in progress
// while no federation tournament is.

const FEDERATION_SQL = [
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  `INSERT INTO clubs (id, name, logo_path) VALUES ('${EVENTO_CLUB.id}', '${EVENTO_CLUB.name}', '${EVENTO_CLUB.logoPath}')`,
  EVENTO_PLAYERS_SQL,
  "INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '2025-01-01', 'tercera'), (2, '2025-01-01', 'tercera'), (3, '2025-01-01', 'tercera'), (4, '2025-01-01', 'tercera')",
  "INSERT INTO player_positions (player_id, year, position) VALUES (1, 2026, 'delantero'), (2, 2026, 'zaguero'), (3, 2026, 'delantero'), (4, 2026, 'zaguero')",
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES (1, 'clausura-regatas-2026', 'Clausura · Regatas', 'regatas', 'finished')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (10, 1, 'tercera', 'A', 1, 2), (11, 1, 'tercera', 'A', 3, 4)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, sets, side_a_pair_id, side_b_pair_id) VALUES (1, 'tercera', 'final', 1, NULL, '2026-10-30T21:00', '[[12,8],[12,10]]', 10, 11)",
];

describe("eventos and the federation reads", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  /** Every federation read a public page or route makes. */
  async function federationReads() {
    const db = proxy.env.DB;
    const tournaments = createD1ArchivedTournamentRepository(db);
    const pages = createD1PublicReads(db);
    return {
      list: await tournaments.list(),
      playerSlugs: await tournaments.playerSlugs(),
      summaries: await tournaments.summaries(),
      eventoSummary: await tournaments.summary("copa-verano"),
      eventoGet: await tournaments.get("copa-verano"),
      liveDot: await tournaments.inProgress(),
      tournamentPaths: await listTournamentPaths({ tournaments }),
      sitemap: await pages.sitemap(),
      profiles: await Promise.all(
        ["ana-diaz", "beto-paz", "caro-sosa", "dani-gil"].map(slug =>
          pages.profile(slug)
        )
      ),
      statistics: await pages.statistics({
        categoria: undefined,
        periodo: "",
      }),
      annual: await pages.annualFigures(["clausura-regatas-2026"], "Tercera"),
    };
  }

  let before: Awaited<ReturnType<typeof federationReads>>;
  let after: Awaited<ReturnType<typeof federationReads>>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    for (const sql of FEDERATION_SQL) await proxy.env.DB.prepare(sql).run();
    before = await federationReads();
    for (const sql of EVENTOS_SQL) await proxy.env.DB.prepare(sql).run();
    after = await federationReads();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("the eventos are really there", async () => {
    const { n } = (await proxy.env.DB.prepare(
      "SELECT count(*) AS n FROM unofficial_matches"
    ).first<{ n: number }>())!;
    expect(n).toBeGreaterThan(0);
  });

  it("every federation read is unchanged", () => {
    expect(after).toEqual(before);
  });

  it("no evento is a tournament, and none lights the live dot", () => {
    expect(after.summaries.map(s => s.slug)).toEqual(["clausura-regatas-2026"]);
    expect(after.eventoSummary).toBeUndefined();
    expect(after.eventoGet).toBeUndefined();
    expect(after.liveDot).toBeUndefined();
    expect(after.tournamentPaths).toEqual([
      "/torneos/",
      "/torneos/clausura-regatas-2026/",
    ]);
  });

  it("an evento's player keeps only the federation tournaments on the profile", () => {
    const ana = after.profiles[0];
    expect(ana.played.map(t => t.slug)).toEqual(["clausura-regatas-2026"]);
  });
});
