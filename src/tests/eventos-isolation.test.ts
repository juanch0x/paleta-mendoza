import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import {
  createD1ArchivedTournamentRepository,
  createD1CategoryRepository,
  createD1PlayerRepository,
  createD1PublicReads,
} from "../data/repositories/d1";
import { createD1EventoRepository } from "../data/repositories/d1-eventos";
import {
  listOnDemandPaths,
  listPublicPlayers,
  resolveProfilePage,
  type PublicSources,
} from "../server/public/pages";
import { listEventosPage } from "../server/public/eventos";
import { liveTournamentResponse } from "../server/public/live-tournament-api";
import { tournamentDataResponse } from "../server/public/tournament-api";
import {
  listTournamentPaths,
  resolveTournamentShell,
} from "../server/public/tournaments";
import {
  EVENTO_CLUB,
  EVENTO_PLAYERS_SQL,
  EVENTOS_SQL,
  UNLISTED_EVENTOS,
  eventosSql,
} from "./evento-fixtures";
import { createMigratedLocalD1 } from "./local-d1";

// Eventos never appear in or change a federation read (issue 34): `/torneos`
// and its tournament pages, the tournament sitemap, the live dot, stats,
// profiles and annual tables. The federation reads are taken before and
// after seeding eventos that share players (with official categories) and
// the club with a finished federation tournament, one of them in progress
// while no federation tournament is. Eli Luz plays only in an evento (no
// federation pair, no official category), as the import creates such
// players: she must never get a profile or show in a federation list. The
// unlisted eventos of issue 44 (one in progress) are seeded too: public by
// link only, they show in no list, and none lights the live dot.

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

/** Eli Luz, only in an evento: a Goma pair of copa-verano and its match. */
const EVENTO_ONLY_SQL = [
  "INSERT INTO players (id, slug, name) VALUES (5, 'eli-luz', 'Eli Luz')",
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (26, 1, 12, NULL, 5, 2)",
  "INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, sets, side_a_pair_id, side_b_pair_id) VALUES (1, 12, 'cuartos', 5, NULL, '2026-12-04T18:00', '[[21,3]]', 26, 23)",
];
const EVENTO_ONLY = "eli-luz";

describe("eventos and the federation reads", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  const publicSources = (): PublicSources => {
    const db = proxy.env.DB;
    return {
      players: createD1PlayerRepository(db),
      categories: createD1CategoryRepository(db),
      archives: createD1ArchivedTournamentRepository(db),
      pages: createD1PublicReads(db),
    };
  };

  /** Every federation read a public page or route makes. */
  async function federationReads() {
    const db = proxy.env.DB;
    const tournaments = createD1ArchivedTournamentRepository(db);
    const pages = createD1PublicReads(db);
    const sources = publicSources();
    return {
      publicPlayers: await listPublicPlayers(sources),
      onDemandPaths: await listOnDemandPaths(sources, {
        statisticsPublished: true,
      }),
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
    for (const sql of [
      ...EVENTOS_SQL,
      ...EVENTO_ONLY_SQL,
      ...eventosSql(UNLISTED_EVENTOS),
    ])
      await proxy.env.DB.prepare(sql).run();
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

  it("the eventos sitemap lists /eventos/ and the listed public eventos, never a draft, an unlisted evento or a tournament", async () => {
    const eventos = createD1EventoRepository(proxy.env.DB);
    expect(
      await listTournamentPaths({ tournaments: eventos }, "/eventos/")
    ).toEqual(["/eventos/", "/eventos/torneo-otono/", "/eventos/copa-verano/"]);
  });

  // Structural, not a filter: the live dot reads the federation
  // `tournaments` table only, so no evento (listed or not) can light it.
  // This pins that with a listed and an unlisted evento in progress.
  it("eventos never light the live dot, and an unlisted one in progress is not in /eventos", async () => {
    const tournaments = createD1ArchivedTournamentRepository(proxy.env.DB);
    const live = await liveTournamentResponse({ tournaments });
    expect(await live.json()).toEqual({ tournament: null });
    expect(after.liveDot).toBeUndefined();
    const eventos = await listEventosPage({
      tournaments: createD1EventoRepository(proxy.env.DB),
    });
    expect(Array.isArray(eventos) && eventos.map(e => e.slug)).toEqual([
      "torneo-otono",
      "copa-verano",
    ]);
  });

  it("an evento's player keeps only the federation tournaments on the profile", () => {
    const ana = after.profiles[0];
    expect(ana.played.map(t => t.slug)).toEqual(["clausura-regatas-2026"]);
  });

  it("a player only in an evento is in no federation read, and has no profile", async () => {
    const mentions = (value: unknown) =>
      JSON.stringify(value).includes(EVENTO_ONLY);
    expect(after.playerSlugs).not.toContain(EVENTO_ONLY);
    expect(mentions(after.publicPlayers)).toBe(false);
    expect(mentions(after.onDemandPaths)).toBe(false);
    expect(mentions(after.sitemap)).toBe(false);
    expect(mentions(after.statistics)).toBe(false);
    expect(mentions(after.annual)).toBe(false);
    expect(
      await resolveProfilePage(publicSources(), { id: EVENTO_ONLY })
    ).toEqual({ kind: "not-found" });
  });

  it("a federation slug is not an evento", async () => {
    const eventos = { tournaments: createD1EventoRepository(proxy.env.DB) };
    const slug = "clausura-regatas-2026";
    expect(await eventos.tournaments.get(slug)).toBeUndefined();
    expect(await eventos.tournaments.summary(slug)).toBeUndefined();
    expect(await resolveTournamentShell(eventos, slug)).toEqual({
      kind: "not-found",
    });
    const response = await tournamentDataResponse(eventos, slug);
    expect(response.status).toBe(404);
  });

  // Last: it adds a federation tournament in progress.
  it("with a federation tournament and an evento in progress, the live dot is the federation one", async () => {
    await proxy.env.DB.prepare(
      "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES (2, 'apertura-regatas-2027', 'Apertura · Regatas', 'regatas', 'in_progress')"
    ).run();
    const tournaments = createD1ArchivedTournamentRepository(proxy.env.DB);
    expect(await tournaments.inProgress()).toEqual({
      slug: "apertura-regatas-2027",
      nombre: "Apertura · Regatas",
    });
    const eventos = createD1EventoRepository(proxy.env.DB);
    expect((await eventos.summary("torneo-otono"))?.inProgress).toBe(true);
    expect((await tournaments.summaries()).map(s => s.slug)).toEqual([
      "apertura-regatas-2027",
      "clausura-regatas-2026",
    ]);
  });
});
