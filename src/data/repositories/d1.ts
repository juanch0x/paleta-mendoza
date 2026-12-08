import {
  and,
  asc,
  eq,
  exists,
  gt,
  not,
  notExists,
  sql,
  type SQL,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { normalizeEmail } from "../../db/email.js";
import {
  admins,
  categories,
  clubs,
  playerCategories,
  playerPositions,
  players,
} from "../../db/schema.js";
import type { CategoriaOficial, PosicionAnual } from "../../domain/player.js";
import type { OfficialWrites } from "../../domain/player-official-change.js";
import { byNombreOficial } from "../../domain/player-names.js";
import type {
  AdminRepository,
  CategoryRepository,
  ClubAdminRepository,
  ClubRepository,
  PlayerAdminRepository,
  PlayerRepository,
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
 * `posiciones`, like a JSON file without them. Players are ordered by name,
 * as the JSON repository orders them.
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
