import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { buildPlayerSeedStatements } from "../../db/seed";
import { buildAnnualTables } from "../../domain/annual-table";
import { buildPeriodViews } from "../../domain/period-filters";
import type { Player } from "../../domain/player";
import { byNombreOficial } from "../../domain/player-names";
import { buildOfficialProfile } from "../../domain/player-official";
import { buildPlayerStats } from "../../domain/player-record";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { loadRegisteredArchives } from "../archives";
import { readPlayerFiles } from "../player-files";
import {
  diagnoseLikelyPromotions,
  diagnosePlayerRegistry,
} from "../tournament-diagnostics";
import { createD1CategoryRepository, createD1PlayerRepository } from "./d1";
import { listStaticCategories } from "./static";
import type { ArchiveRecord } from "./types";

/** Aliases are not imported (issue 08); everything else must match. */
function withoutAlias(player: Player): Player {
  const copy = { ...player };
  delete copy.alias;
  return copy;
}

async function runSeed(db: D1Database, players: readonly Player[]) {
  const statements = buildPlayerSeedStatements(players, listStaticCategories());
  await db.batch(statements.map(statement => db.prepare(statement)));
}

async function counts(db: D1Database) {
  return db
    .prepare(
      "SELECT (SELECT count(*) FROM players) AS players, " +
        "(SELECT count(*) FROM player_categories) AS categories, " +
        "(SELECT count(*) FROM player_positions) AS positions"
    )
    .first<{ players: number; categories: number; positions: number }>();
}

/** Dates around the category changes and season boundaries in the data. */
function profileDates(players: readonly Player[]): string[] {
  const fixed = ["2025-12-31", "2026-01-01", "2026-06-30", "2026-12-31"];
  const changes = players.flatMap(player =>
    (player.categorias ?? []).flatMap(entry => {
      const day = new Date(`${entry.desde}T00:00:00Z`);
      day.setUTCDate(day.getUTCDate() - 1);
      return [entry.desde, day.toISOString().slice(0, 10)];
    })
  );
  return [...new Set([...fixed, ...changes])].sort();
}

describe("PlayerRepository parity", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const fromJson = readPlayerFiles().sort(byNombreOficial);
  const archives = loadRegisteredArchives() as unknown as ArchiveRecord[];
  const categories = listStaticCategories();
  let fromD1: Player[];

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    await runSeed(proxy.env.DB, fromJson);
    fromD1 = await createD1PlayerRepository(proxy.env.DB).list();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("imports every player, category entry and position from the JSON files", async () => {
    expect(await counts(proxy.env.DB)).toEqual({
      players: fromJson.length,
      categories: fromJson.flatMap(p => p.categorias ?? []).length,
      positions: fromJson.flatMap(p => p.posiciones ?? []).length,
    });
  });

  it("returns the same players from the JSON files and from a seeded D1, without aliases", () => {
    expect(fromJson.length).toBeGreaterThan(0);
    expect(fromD1).toEqual(fromJson.map(withoutAlias));
  });

  it("reads categories from D1 equal to the static list used to map names", async () => {
    expect(await createD1CategoryRepository(proxy.env.DB).list()).toEqual(
      categories
    );
  });

  it("derives the same official profile for every player on fixed dates", () => {
    const d1ById = new Map(fromD1.map(player => [player.id, player]));
    for (const date of profileDates(fromJson)) {
      for (const player of fromJson) {
        expect(
          buildOfficialProfile(d1ById.get(player.id)!, date, categories)
        ).toEqual(buildOfficialProfile(player, date, categories));
      }
    }
  });

  it("derives the same annual tables and player stats for every period view", () => {
    const views = [
      ...buildPeriodViews(archives),
      ...buildPeriodViews(archives, { todosLosAnios: true, porTorneo: true }),
    ];
    expect(views.length).toBeGreaterThan(1);

    for (const view of views) {
      const tablesFromJson = buildAnnualTables(
        fromJson,
        view.torneos,
        categories
      ).map(table => ({
        ...table,
        filas: table.filas.map(fila => ({
          ...fila,
          player: withoutAlias(fila.player),
        })),
      }));
      expect(buildAnnualTables(fromD1, view.torneos, categories)).toEqual(
        tablesFromJson
      );

      const statsFromJson = buildPlayerStats(
        fromJson,
        view.torneos,
        categories
      ).map(entry => ({ ...entry, player: withoutAlias(entry.player) }));
      expect(buildPlayerStats(fromD1, view.torneos, categories)).toEqual(
        statsFromJson
      );
    }
  });

  it("derives the same registry and likely-promotion diagnostics", () => {
    for (const date of profileDates(fromJson)) {
      expect(diagnosePlayerRegistry(fromD1, date)).toEqual(
        diagnosePlayerRegistry(fromJson, date)
      );
    }
    expect(diagnoseLikelyPromotions(fromD1, archives, categories)).toEqual(
      diagnoseLikelyPromotions(fromJson, archives, categories)
    );
  });

  it("seeds idempotently: running the import again changes no count", async () => {
    const before = await counts(proxy.env.DB);
    await runSeed(proxy.env.DB, fromJson);

    expect(await counts(proxy.env.DB)).toEqual(before);
  });

  it("does not overwrite a player, category entry or position edited after the import", async () => {
    const [player] = fromJson.filter(
      p => p.categorias?.length && p.posiciones?.length
    );
    const id = `(SELECT id FROM players WHERE slug = '${player.id}')`;
    await proxy.env.DB.batch([
      proxy.env.DB.prepare(
        "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/r.png')"
      ),
      proxy.env.DB.prepare(
        `UPDATE players SET name = 'Edited Name', club_id = 'regatas' WHERE slug = '${player.id}'`
      ),
      proxy.env.DB.prepare(
        `UPDATE player_categories SET category_id = 'primera' WHERE player_id = ${id}`
      ),
      proxy.env.DB.prepare(
        `UPDATE player_positions SET position = CASE position WHEN 'delantero' THEN 'zaguero' ELSE 'delantero' END WHERE player_id = ${id}`
      ),
    ]);
    const read = async () => ({
      club: await proxy.env.DB.prepare(
        `SELECT club_id FROM players WHERE slug = '${player.id}'`
      ).first<string>("club_id"),
      player: (await createD1PlayerRepository(proxy.env.DB).list()).find(
        p => p.id === player.id
      ),
    });
    const edited = await read();
    expect(edited.club).toBe("regatas");
    expect(edited.player?.nombreOficial).toBe("Edited Name");
    expect(edited.player).not.toEqual(withoutAlias(player));

    await runSeed(proxy.env.DB, fromJson);

    expect(await read()).toEqual(edited);
  });

  // Known limitation, why the import is one-time (`playerImportRefusal`):
  // conflicts are detected on key columns only, so an edited key brings the
  // old row back on a re-run.
  it("re-inserts a player whose slug was edited, as a duplicate, when re-run over existing rows", async () => {
    const player = fromJson[fromJson.length - 1];
    await proxy.env.DB.prepare(
      `UPDATE players SET slug = '${player.id}-renamed' WHERE slug = '${player.id}'`
    ).run();
    const before = await counts(proxy.env.DB);

    await runSeed(proxy.env.DB, fromJson);

    const after = await counts(proxy.env.DB);
    expect(after?.players).toBe(before!.players + 1);
    const names = (await createD1PlayerRepository(proxy.env.DB).list())
      .filter(p => p.nombreOficial === player.nombreOficial)
      .map(p => p.id)
      .sort();
    expect(names).toEqual([player.id, `${player.id}-renamed`].sort());
  });
});
