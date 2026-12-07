import { asc, eq } from "drizzle-orm";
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
 * Players as the admin reads and writes them in the D1 `players` table. The
 * list carries each player's category history, so the admin can show the
 * category in effect today; editing that history is not done here.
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
    async create(player) {
      // The UNIQUE slug decides, so two saves racing for the same name cannot
      // both win.
      const inserted = await db
        .insert(players)
        .values(player)
        .onConflictDoNothing({ target: players.slug })
        .returning({ id: players.id });
      return inserted.length ? "created" : "duplicate";
    },
    async update(player) {
      const updated = await db
        .update(players)
        .set({ name: player.name, clubId: player.clubId })
        .where(eq(players.slug, player.slug))
        .returning({ id: players.id });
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
