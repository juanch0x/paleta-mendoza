import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  not,
  notExists,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { alias } from "drizzle-orm/sqlite-core";

import type { ClubId } from "../clubs.js";
import { normalizeEmail } from "../../db/email.js";
import {
  admins,
  categories,
  clubs,
  matches,
  pairs,
  playerCategories,
  playerPositions,
  players,
  tournaments,
} from "../../db/schema.js";
import { faseOfStageId } from "../../db/stages.js";
import {
  editionOf,
  tournamentDate,
  tournamentDisplayDate,
  tournamentScope,
  type ArchivedPareja,
} from "../../domain/archived-tournament.js";
import type {
  CategoriaOficial,
  Posicion,
  PosicionAnual,
} from "../../domain/player.js";
import type { OfficialWrites } from "../../domain/player-official-change.js";
import { byNombreOficial } from "../../domain/player-names.js";
import type {
  Pareja,
  Participante,
  PartidoResuelto,
  SetScore,
} from "../../domain/types.js";
import type {
  AdminRepository,
  ArchivedTournamentRepository,
  ArchiveRecord,
  CategoryRepository,
  ClubAdminRepository,
  ClubRepository,
  FinishedTournamentRepository,
  PlayerAdminRepository,
  PlayerRepository,
  PublicTournamentRepository,
  TournamentOutline,
  TournamentSummary,
} from "./types.js";

/** Clubs backed by the D1 `clubs` table, read through the `DB` binding. */
export function createD1ClubRepository(database: D1Database): ClubRepository {
  const db = drizzle(database);

  return {
    async list() {
      return db.select().from(clubs).orderBy(asc(clubs.id));
    },
  };
}

/** Official categories backed by the D1 `categories` table, highest first. */
export function createD1CategoryRepository(
  database: D1Database
): CategoryRepository {
  const db = drizzle(database);

  return {
    async list() {
      return db.select().from(categories).orderBy(asc(categories.sortOrder));
    },
  };
}

/**
 * Players backed by the D1 `players`, `player_categories` and
 * `player_positions` tables, in the domain `Player` shape: `id` holds the
 * slug and `nombreOficial` the name. Category history is ordered by date and
 * positions by year; a player with no rows has no `categorias` or
 * `posiciones`. Players are ordered by name (`byNombreOficial`).
 */
export function createD1PlayerRepository(
  database: D1Database
): PlayerRepository {
  const db = drizzle(database);

  return {
    async list() {
      const [playerRows, categoryRows, positionRows] = await db.batch([
        db.select().from(players),
        db
          .select({
            playerId: playerCategories.playerId,
            desde: playerCategories.since,
            categoria: categories.name,
          })
          .from(playerCategories)
          .innerJoin(categories, eq(categories.id, playerCategories.categoryId))
          .orderBy(asc(playerCategories.playerId), asc(playerCategories.since)),
        db
          .select()
          .from(playerPositions)
          .orderBy(asc(playerPositions.playerId), asc(playerPositions.year)),
      ]);

      const categoriasBy = new Map<number, CategoriaOficial[]>();
      for (const { playerId, desde, categoria } of categoryRows) {
        const list = categoriasBy.get(playerId) ?? [];
        list.push({ desde, categoria });
        categoriasBy.set(playerId, list);
      }
      const posicionesBy = new Map<number, PosicionAnual[]>();
      for (const { playerId, year, position } of positionRows) {
        const list = posicionesBy.get(playerId) ?? [];
        list.push({ anio: year, posicion: position });
        posicionesBy.set(playerId, list);
      }

      return playerRows
        .map(row => {
          const categorias = categoriasBy.get(row.id);
          const posiciones = posicionesBy.get(row.id);
          return {
            id: row.slug,
            nombreOficial: row.name,
            ...(categorias && { categorias }),
            ...(posiciones && { posiciones }),
          };
        })
        .sort(byNombreOficial);
    },
  };
}

/** Clubs as the admin reads and writes them in the D1 `clubs` table. */
export function createD1ClubAdminRepository(
  database: D1Database
): ClubAdminRepository {
  const db = drizzle(database);

  return {
    ...createD1ClubRepository(database),
    async get(id) {
      const rows = await db
        .select()
        .from(clubs)
        .where(eq(clubs.id, id))
        .limit(1);
      return rows[0];
    },
    async create(club) {
      // The primary key decides uniqueness, so two saves racing for the same
      // slug cannot both win.
      const inserted = await db
        .insert(clubs)
        .values(club)
        .onConflictDoNothing({ target: clubs.id })
        .returning({ id: clubs.id });
      return inserted.length ? "created" : "duplicate";
    },
    async update(club) {
      const updated = await db
        .update(clubs)
        .set({ name: club.name, logoPath: club.logoPath })
        .where(eq(clubs.id, club.id))
        .returning({ id: clubs.id });
      return updated.length ? "updated" : "not-found";
    },
  };
}

/**
 * Players as the admin reads and writes them in the D1 `players` table, with
 * their category history (`player_categories`) and positions
 * (`player_positions`). The list carries each player's category history, so
 * the admin can show the category in effect today. An update writes the
 * player and the planned history rows (see `planOfficialChange`) in one
 * batch, so they change together or not at all.
 */
export function createD1PlayerAdminRepository(
  database: D1Database
): PlayerAdminRepository {
  const db = drizzle(database);
  const record = {
    slug: players.slug,
    name: players.name,
    clubId: players.clubId,
  };
  /** The integer id of the player `slug`, as a subquery. */
  const idOf = (slug: string) =>
    sql<number>`(SELECT ${players.id} FROM ${players} WHERE ${players.slug} = ${slug})`;
  /** A player's id: a known number, or the subquery of a slug. */
  type PlayerId = number | SQL<number>;
  const categoryRow = (playerId: PlayerId, since: string) =>
    and(
      eq(playerCategories.playerId, playerId),
      eq(playerCategories.since, since)
    );
  const positionRow = (playerId: PlayerId, year: number) =>
    and(eq(playerPositions.playerId, playerId), eq(playerPositions.year, year));

  /**
   * A statement that fails, so the whole batch writes nothing, unless
   * `expected` holds for the player. It inserts a category row whose date
   * breaks the `since` CHECK. A batch is a transaction but cannot branch,
   * and an UPDATE or DELETE that matches no row does not fail on its own.
   */
  function failUnless(playerId: PlayerId, expected: SQL) {
    return db.insert(playerCategories).select(
      db
        .select({
          playerId: players.id,
          since: sql<string>`'stale'`.as("since"),
          categoryId: sql<string>`'stale'`.as("category_id"),
        })
        .from(players)
        .where(and(eq(players.id, playerId), not(expected)))
    );
  }

  /**
   * The statements of the category and position writes of a player. An
   * update or delete is keyed on a row the planner read (the latest
   * category row, this year's position); if another save changed it since,
   * a guard fails the batch instead of saving a plan made from stale rows.
   */
  function officialStatements(
    playerId: PlayerId,
    official: OfficialWrites = {}
  ) {
    const statements = [];
    const category = official.category;
    if (category?.kind === "update" || category?.kind === "delete") {
      // The row is still there and still the latest one.
      statements.push(
        failUnless(
          playerId,
          and(
            exists(
              db
                .select({ one: sql`1` })
                .from(playerCategories)
                .where(categoryRow(playerId, category.since))
            ),
            notExists(
              db
                .select({ one: sql`1` })
                .from(playerCategories)
                .where(
                  and(
                    eq(playerCategories.playerId, playerId),
                    gt(playerCategories.since, category.since)
                  )
                )
            )
          )!
        )
      );
    }
    if (category?.kind === "insert") {
      statements.push(
        db.insert(playerCategories).values({ playerId, ...category.row })
      );
    } else if (category?.kind === "update") {
      statements.push(
        db
          .update(playerCategories)
          .set({ categoryId: category.categoryId })
          .where(categoryRow(playerId, category.since))
      );
    } else if (category?.kind === "delete") {
      statements.push(
        db.delete(playerCategories).where(categoryRow(playerId, category.since))
      );
    }
    const position = official.position;
    if (position?.kind === "upsert") {
      statements.push(
        db
          .insert(playerPositions)
          .values({ playerId, ...position.row })
          .onConflictDoUpdate({
            target: [playerPositions.playerId, playerPositions.year],
            set: { position: position.row.position },
          })
      );
    } else if (position?.kind === "delete") {
      statements.push(
        failUnless(
          playerId,
          exists(
            db
              .select({ one: sql`1` })
              .from(playerPositions)
              .where(positionRow(playerId, position.year))
          )
        ),
        db.delete(playerPositions).where(positionRow(playerId, position.year))
      );
    }
    return statements;
  }

  return {
    async list() {
      const [playerRows, categoryRows] = await db.batch([
        db.select({ id: players.id, ...record }).from(players),
        db
          .select({
            playerId: playerCategories.playerId,
            desde: playerCategories.since,
            categoria: categories.name,
          })
          .from(playerCategories)
          .innerJoin(categories, eq(categories.id, playerCategories.categoryId))
          .orderBy(asc(playerCategories.playerId), asc(playerCategories.since)),
      ]);

      const categoriasBy = new Map<number, CategoriaOficial[]>();
      for (const { playerId, desde, categoria } of categoryRows) {
        const list = categoriasBy.get(playerId) ?? [];
        list.push({ desde, categoria });
        categoriasBy.set(playerId, list);
      }

      return playerRows
        .map(({ id, ...player }) => ({
          ...player,
          categorias: categoriasBy.get(id) ?? [],
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "es"));
    },
    async get(slug) {
      const rows = await db
        .select(record)
        .from(players)
        .where(eq(players.slug, slug))
        .limit(1);
      return rows[0];
    },
    async official(slug) {
      const [found, categoryRows, positionRows] = await db.batch([
        db
          .select({ id: players.id })
          .from(players)
          .where(eq(players.slug, slug)),
        db
          .select({
            since: playerCategories.since,
            categoryId: playerCategories.categoryId,
          })
          .from(playerCategories)
          .where(eq(playerCategories.playerId, idOf(slug)))
          .orderBy(asc(playerCategories.since)),
        db
          .select({
            year: playerPositions.year,
            position: playerPositions.position,
          })
          .from(playerPositions)
          .where(eq(playerPositions.playerId, idOf(slug)))
          .orderBy(asc(playerPositions.year)),
      ]);
      if (!found.length) return undefined;
      return { categories: categoryRows, positions: positionRows };
    },
    async create(player, official = {}) {
      // The UNIQUE slug decides, so two saves racing for the same name cannot
      // both win.
      const inserted = await db
        .insert(players)
        .values(player)
        .onConflictDoNothing({ target: players.slug })
        .returning({ id: players.id });
      const id = inserted[0]?.id;
      if (id === undefined) return "duplicate";

      // The first rows go to the player this request inserted, by id, never
      // to another player who already had the slug.
      const [first, ...rest] = officialStatements(id, official);
      if (first) {
        try {
          await db.batch([first, ...rest]);
        } catch (error) {
          // Nothing references a player created a moment ago, so removing it
          // leaves the tables as they were; the admin can save again.
          await db.delete(players).where(eq(players.id, id));
          throw error;
        }
      }
      return "created";
    },
    async update(player, official) {
      const [updated] = await db.batch([
        db
          .update(players)
          .set({ name: player.name, clubId: player.clubId })
          .where(eq(players.slug, player.slug))
          .returning({ id: players.id }),
        ...officialStatements(idOf(player.slug), official),
      ]);
      return updated.length ? "updated" : "not-found";
    },
  };
}

/**
 * Finished tournaments backed by the D1 `tournaments`, `pairs` and `matches`
 * tables, in the archive document shape the domain uses, newest first by
 * `tournamentDate`. `list()` and `get(slug)` run three queries in one batch,
 * whatever the number of tournaments; `get` reads only the requested
 * tournament's pairs and matches. `summaries()` runs one query and reads no
 * pair.
 *
 * Derived on read, not stored: pair `nombre` (the current registry names
 * joined with " / "), the display `fecha` (month and year of the first
 * match), `edition` (the name before " · "), `hostClubName` and `clubLogo`
 * (from `clubs`) and `alcance`. Pair ids are the D1 integer ids as text and
 * match ids the match number. The `semifinal` stage is the domain's `semi`.
 */
export function createD1ArchivedTournamentRepository(
  database: D1Database
): ArchivedTournamentRepository &
  FinishedTournamentRepository &
  PublicTournamentRepository {
  const db = drizzle(database);
  const player1 = alias(players, "player_1");
  const player2 = alias(players, "player_2");
  const finished = eq(tournaments.status, "finished");
  // Columns that share a name across joined tables (`name`, `slug`) get an
  // alias: D1 returns rows keyed by column name, so the last one would win.

  /** Newest first by first match date (`tournamentDate`), then by slug. */
  const newestFirst = (
    a: { slug: string },
    b: { slug: string },
    dateA: string | undefined,
    dateB: string | undefined
  ) => (dateB ?? "").localeCompare(dateA ?? "") || a.slug.localeCompare(b.slug);

  /** The tournaments that match `where`, in no particular order. */
  async function read(where: SQL): Promise<ArchiveRecord[]> {
    const [tournamentRows, pairRows, matchRows] = await db.batch([
      db
        .select({
          id: tournaments.id,
          slug: tournaments.slug,
          name: tournaments.name,
          clubId: tournaments.clubId,
          clubName: sql<string>`${clubs.name}`.as("club_name"),
          clubLogo: clubs.logoPath,
        })
        .from(tournaments)
        .innerJoin(clubs, eq(clubs.id, tournaments.clubId))
        .where(where),
      db
        .select({
          id: pairs.id,
          tournamentId: pairs.tournamentId,
          categoria: categories.name,
          zona: pairs.zone,
          slug1: sql<string>`${player1.slug}`.as("slug_1"),
          name1: sql<string>`${player1.name}`.as("name_1"),
          slug2: sql<string>`${player2.slug}`.as("slug_2"),
          name2: sql<string>`${player2.name}`.as("name_2"),
        })
        .from(pairs)
        .innerJoin(tournaments, eq(tournaments.id, pairs.tournamentId))
        .innerJoin(categories, eq(categories.id, pairs.categoryId))
        .innerJoin(player1, eq(player1.id, pairs.player1Id))
        .innerJoin(player2, eq(player2.id, pairs.player2Id))
        .where(where)
        .orderBy(asc(pairs.id)),
      db
        .select({
          tournamentId: matches.tournamentId,
          number: matches.number,
          categoria: categories.name,
          stageId: matches.stageId,
          zona: matches.zone,
          scheduledAt: matches.scheduledAt,
          nota: matches.note,
          sets: matches.sets,
          sideA: matches.sideAPairId,
          sideB: matches.sideBPairId,
        })
        .from(matches)
        .innerJoin(tournaments, eq(tournaments.id, matches.tournamentId))
        .innerJoin(categories, eq(categories.id, matches.categoryId))
        .where(where)
        .orderBy(asc(matches.tournamentId), asc(matches.number)),
    ]);

    const parejasBy = new Map<number, ArchivedPareja[]>();
    const parejaById = new Map<number, Pareja>();
    for (const row of pairRows) {
      // A match side carries the pair without its players, as in the archives.
      const pareja: Pareja = {
        id: String(row.id),
        categoria: row.categoria,
        ...(row.zona !== null && { zona: row.zona }),
        nombre: `${row.name1} / ${row.name2}`,
      };
      parejaById.set(row.id, pareja);
      const list = parejasBy.get(row.tournamentId) ?? [];
      list.push({ ...pareja, jugadores: [row.slug1, row.slug2] });
      parejasBy.set(row.tournamentId, list);
    }

    const side = (pairId: number | null): Participante => {
      const pareja = pairId === null ? undefined : parejaById.get(pairId);
      return pareja
        ? { tipo: "pareja", pareja }
        : { tipo: "label", label: "A definir" };
    };

    const partidosBy = new Map<number, PartidoResuelto[]>();
    for (const row of matchRows) {
      const [fecha, hora] = row.scheduledAt?.split("T") ?? [];
      const partido: PartidoResuelto = {
        id: String(row.number),
        categoria: row.categoria,
        fase: faseOfStageId(row.stageId),
        ...(row.zona !== null && { zona: row.zona }),
        ...(fecha !== undefined && { fecha }),
        ...(hora !== undefined && { hora }),
        ...(row.nota !== null && { nota: row.nota }),
        sets: row.sets === null ? [] : (JSON.parse(row.sets) as SetScore[]),
        a: side(row.sideA),
        b: side(row.sideB),
      };
      const list = partidosBy.get(row.tournamentId) ?? [];
      list.push(partido);
      partidosBy.set(row.tournamentId, list);
    }

    return tournamentRows.map(row => {
      const partidos = partidosBy.get(row.id) ?? [];
      return {
        slug: row.slug,
        nombre: row.name,
        fecha: tournamentDisplayDate({ partidos }),
        edition: editionOf(row.name),
        hostClubName: row.clubName,
        clubId: row.clubId as ClubId,
        clubLogo: row.clubLogo,
        alcance: tournamentScope({ partidos }),
        parejas: parejasBy.get(row.id) ?? [],
        partidos,
      };
    });
  }

  /**
   * Summaries of the tournaments that match `where`, with the date the list
   * sorts by, in one query: no pair or match row is returned, only the first
   * match's `scheduled_at`.
   */
  async function readSummaries(where: SQL) {
    const rows = await db
      .select({
        slug: tournaments.slug,
        name: tournaments.name,
        clubId: tournaments.clubId,
        clubName: sql<string>`${clubs.name}`.as("club_name"),
        clubLogo: clubs.logoPath,
        firstMatch: sql<string | null>`min(${matches.scheduledAt})`.as(
          "first_match"
        ),
      })
      .from(tournaments)
      .innerJoin(clubs, eq(clubs.id, tournaments.clubId))
      .leftJoin(matches, eq(matches.tournamentId, tournaments.id))
      .where(where)
      .groupBy(tournaments.id);
    return rows.map(row => {
      // The first match's date, as `tournamentDate` takes it from `fecha`.
      const partidos = row.firstMatch
        ? [{ fecha: row.firstMatch.slice(0, 10) }]
        : [];
      const summary: TournamentSummary = {
        slug: row.slug,
        nombre: row.name,
        fecha: tournamentDisplayDate({ partidos }),
        edition: editionOf(row.name),
        hostClubName: row.clubName,
        clubId: row.clubId as ClubId,
        clubLogo: row.clubLogo,
      };
      return { summary, date: tournamentDate({ partidos }) };
    });
  }

  /**
   * Outlines of the finished tournaments that match `where`, newest first,
   * in at most two queries: the tournaments with their first match date (an
   * indexed `min()` per tournament, no match rows), and, with `withPairs`, the
   * players of their pairs (only those that match `withPairs.only`, if given).
   */
  async function readOutlines(
    where: SQL,
    withPairs: false | { only?: SQL }
  ): Promise<TournamentOutline[]> {
    const tournamentQuery = db
      .select({
        id: tournaments.id,
        slug: tournaments.slug,
        name: tournaments.name,
        // Written out: in a one-table select Drizzle leaves column names
        // unqualified, so `tournaments.id` would bind to `matches.id`.
        firstMatch: sql<string | null>`${sql.raw(
          `(SELECT min("scheduled_at") FROM "matches" WHERE "matches"."tournament_id" = "tournaments"."id")`
        )}`.as("first_match"),
      })
      .from(tournaments)
      .where(where);
    const [tournamentRows, pairRows] = withPairs
      ? await db.batch([
          tournamentQuery,
          db
            .select({
              tournamentId: pairs.tournamentId,
              slug1: sql<string>`${player1.slug}`.as("slug_1"),
              slug2: sql<string>`${player2.slug}`.as("slug_2"),
            })
            .from(pairs)
            .innerJoin(tournaments, eq(tournaments.id, pairs.tournamentId))
            .innerJoin(player1, eq(player1.id, pairs.player1Id))
            .innerJoin(player2, eq(player2.id, pairs.player2Id))
            .where(and(where, withPairs.only))
            .orderBy(asc(pairs.id)),
        ])
      : [await tournamentQuery, []];

    const parejasBy = new Map<number, TournamentOutline["parejas"]>();
    for (const { tournamentId, slug1, slug2 } of pairRows) {
      const list = parejasBy.get(tournamentId) ?? [];
      list.push({ jugadores: [slug1, slug2] });
      parejasBy.set(tournamentId, list);
    }

    return tournamentRows
      .map(row => {
        // The first match's date, as `tournamentDate` takes it from `fecha`.
        const fecha = row.firstMatch?.slice(0, 10);
        const outline: TournamentOutline = {
          slug: row.slug,
          nombre: row.name,
          edition: editionOf(row.name),
          partidos: fecha ? [{ fecha }] : [],
          parejas: parejasBy.get(row.id) ?? [],
        };
        return { outline, date: fecha };
      })
      .sort((a, b) => newestFirst(a.outline, b.outline, a.date, b.date))
      .map(({ outline }) => outline);
  }

  /** Whether a pair has the player with this slug. */
  const pairOf = (playerSlug: string) => {
    const id = sql<number>`(SELECT ${players.id} FROM ${players} WHERE ${players.slug} = ${playerSlug})`;
    return or(eq(pairs.player1Id, id), eq(pairs.player2Id, id))!;
  };

  return {
    async outlines({ withPlayers = false } = {}) {
      return readOutlines(finished, withPlayers && {});
    },
    async outlinesOf(playerSlug) {
      const played = inArray(
        tournaments.id,
        db
          .select({ id: pairs.tournamentId })
          .from(pairs)
          .where(pairOf(playerSlug))
      );
      return readOutlines(and(finished, played)!, { only: pairOf(playerSlug) });
    },
    async playerSlugs() {
      // One indexed lookup per player that stops at the first pair, instead
      // of reading every pair. Written out, for the correlated `players`.
      const rows = await db.all<{ slug: string }>(
        sql.raw(
          `SELECT "slug" FROM "players" WHERE EXISTS (SELECT 1 FROM "pairs" INNER JOIN "tournaments" ON "tournaments"."id" = "pairs"."tournament_id" WHERE "tournaments"."status" = 'finished' AND ("pairs"."player_1_id" = "players"."id" OR "pairs"."player_2_id" = "players"."id"))`
        )
      );
      return rows.map(row => row.slug);
    },
    async records(slugs) {
      if (slugs.length === 0) return [];
      const bySlug = new Map(
        (await read(and(finished, inArray(tournaments.slug, [...slugs]))!)).map(
          record => [record.slug, record]
        )
      );
      return slugs.flatMap(slug => bySlug.get(slug) ?? []);
    },
    async annualFigures(slugs, categoria) {
      if (slugs.length === 0) return { filas: [], periodEnd: undefined };
      const rows = await db.all<{
        jugador: string;
        posicion: Posicion;
        titulos: number;
        finales: number;
        ganados: number;
        perdidos: number;
        period_end: string | null;
      }>(annualFiguresQuery(slugs, categoria));
      return {
        filas: rows.map(row => ({
          jugador: row.jugador,
          posicion: row.posicion,
          figures: {
            titulos: row.titulos,
            finales: row.finales,
            partidosGanados: row.ganados,
            partidosPerdidos: row.perdidos,
          },
        })),
        periodEnd: rows[0]?.period_end ?? undefined,
      };
    },
    async list() {
      return (await read(finished))
        .map(record => ({ record, date: tournamentDate(record) }))
        .sort((a, b) => newestFirst(a.record, b.record, a.date, b.date))
        .map(({ record }) => record);
    },
    async get(slug) {
      const [record] = await read(and(finished, eq(tournaments.slug, slug))!);
      return record;
    },
    async summaries() {
      return (await readSummaries(finished))
        .sort((a, b) => newestFirst(a.summary, b.summary, a.date, b.date))
        .map(({ summary }) => summary);
    },
    async summary(slug) {
      const [found] = await readSummaries(
        and(finished, eq(tournaments.slug, slug))!
      );
      return found?.summary;
    },
  };
}

/**
 * The annual table figures of one category over the finished tournaments
 * with these slugs, aggregated in SQL: one row per player and position, so
 * no match row reaches the Worker. It counts as `annualTableEntries` (the
 * reference, tested against this):
 * - a match has a winner when both sides are pairs and one side won more
 *   sets (`matchResult`); a set goes to side a only when it scored more;
 * - a pair reached the final when it played a `final` match, scored or not,
 *   and won the title when it won it;
 * - every pair of the category gives its two players a row, even without a
 *   match;
 * - a tournament counts for a player on its first match date
 *   (`tournamentDate`), only in the official category held that day and
 *   under the position of that year (`categoryOn`, `positionIn`: the latest
 *   entry on or before, else the first). Undated tournaments count nowhere.
 * `period_end` is the last match date of the tournaments, on every row.
 */
function annualFiguresQuery(slugs: readonly string[], categoria: string) {
  const slugList = sql.join(
    slugs.map(slug => sql`${slug}`),
    sql`, `
  );
  return sql`
WITH
cat AS (SELECT "id" FROM "categories" WHERE "name" = ${categoria}),
t AS (
  SELECT "tournaments"."id" AS "id",
    (SELECT substr(min("matches"."scheduled_at"), 1, 10) FROM "matches"
      WHERE "matches"."tournament_id" = "tournaments"."id") AS "fecha"
  FROM "tournaments"
  WHERE "tournaments"."status" = 'finished' AND "tournaments"."slug" IN (${slugList})
),
results AS (
  SELECT "side_a_pair_id" AS "a", "side_b_pair_id" AS "b",
    "stage_id" = 'final' AS "final",
    (SELECT count(*) FROM json_each("matches"."sets")
      WHERE json_extract("value", '$[0]') > json_extract("value", '$[1]')) AS "sets_a",
    coalesce(json_array_length("matches"."sets"), 0) AS "sets"
  FROM "matches"
  WHERE "matches"."tournament_id" IN (SELECT "id" FROM t)
    AND "matches"."category_id" = (SELECT "id" FROM cat)
    AND "side_a_pair_id" IS NOT NULL AND "side_b_pair_id" IS NOT NULL
),
sides AS (
  SELECT "a" AS "pair_id", "final",
    CASE WHEN 2 * "sets_a" = "sets" THEN NULL ELSE 2 * "sets_a" > "sets" END AS "won"
  FROM results
  UNION ALL
  SELECT "b", "final",
    CASE WHEN 2 * "sets_a" = "sets" THEN NULL ELSE 2 * "sets_a" < "sets" END
  FROM results
),
pair_figures AS (
  SELECT "pairs"."tournament_id" AS "tournament_id",
    "pairs"."player_1_id" AS "player_1_id", "pairs"."player_2_id" AS "player_2_id",
    coalesce(max(sides."final"), 0) AS "finales",
    coalesce(sum(sides."won" AND sides."final"), 0) AS "titulos",
    coalesce(sum(sides."won" = 1), 0) AS "ganados",
    coalesce(sum(sides."won" = 0), 0) AS "perdidos"
  FROM "pairs" LEFT JOIN sides ON sides."pair_id" = "pairs"."id"
  WHERE "pairs"."tournament_id" IN (SELECT "id" FROM t)
    AND "pairs"."category_id" = (SELECT "id" FROM cat)
  GROUP BY "pairs"."id"
),
player_figures AS (
  SELECT "player_1_id" AS "player_id", "tournament_id", "finales", "titulos", "ganados", "perdidos"
  FROM pair_figures
  UNION ALL
  SELECT "player_2_id", "tournament_id", "finales", "titulos", "ganados", "perdidos"
  FROM pair_figures
),
counted AS (
  SELECT pf."player_id" AS "player_id", pf."finales" AS "finales", pf."titulos" AS "titulos",
    pf."ganados" AS "ganados", pf."perdidos" AS "perdidos",
    coalesce(
      (SELECT "category_id" FROM "player_categories"
        WHERE "player_categories"."player_id" = pf."player_id" AND "since" <= t."fecha"
        ORDER BY "since" DESC LIMIT 1),
      (SELECT "category_id" FROM "player_categories"
        WHERE "player_categories"."player_id" = pf."player_id"
        ORDER BY "since" LIMIT 1)
    ) AS "official",
    coalesce(
      (SELECT "position" FROM "player_positions"
        WHERE "player_positions"."player_id" = pf."player_id"
          AND "year" <= CAST(substr(t."fecha", 1, 4) AS INTEGER)
        ORDER BY "year" DESC LIMIT 1),
      (SELECT "position" FROM "player_positions"
        WHERE "player_positions"."player_id" = pf."player_id"
        ORDER BY "year" LIMIT 1)
    ) AS "posicion"
  FROM player_figures pf INNER JOIN t ON t."id" = pf."tournament_id"
  WHERE t."fecha" IS NOT NULL
)
SELECT "players"."slug" AS "jugador", counted."posicion" AS "posicion",
  sum(counted."titulos") AS "titulos", sum(counted."finales") AS "finales",
  sum(counted."ganados") AS "ganados", sum(counted."perdidos") AS "perdidos",
  (SELECT substr(max("matches"."scheduled_at"), 1, 10) FROM "matches"
    WHERE "matches"."tournament_id" IN (SELECT "id" FROM t)) AS "period_end"
FROM counted INNER JOIN "players" ON "players"."id" = counted."player_id"
WHERE counted."posicion" IS NOT NULL AND counted."official" = (SELECT "id" FROM cat)
GROUP BY counted."player_id", counted."posicion"
ORDER BY "players"."slug"`;
}

/** Admins backed by the D1 `admins` table, read through the `DB` binding. */
export function createD1AdminRepository(database: D1Database): AdminRepository {
  const db = drizzle(database);

  return {
    async isAdmin(email) {
      const normalized = normalizeEmail(email);
      if (!normalized) return false;
      const rows = await db
        .select({ email: admins.email })
        .from(admins)
        .where(eq(admins.email, normalized))
        .limit(1);
      return rows.length > 0;
    },
  };
}
