import { sql } from "drizzle-orm";
import {
  check,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

// D1 schema, see docs/adr/0001-replace-sheets-with-d1.md ("Data model").
// Every foreign key must use `onDelete: "restrict"`, never "cascade", and
// every generated migration is reviewed by hand before it is applied.

/** A club. The slug is the primary key, as in `src/data/clubs.ts`. */
export const clubs = sqliteTable("clubs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  logoPath: text("logo_path").notNull(),
});

export type ClubRow = typeof clubs.$inferSelect;

/**
 * An official federation category. A lower `sort_order` is a higher
 * category. Orders leave gaps (10, 20, 30, 40) so a new category (Elite 0,
 * Quinta 50) is one `INSERT` in a migration and nothing is renumbered. Rows
 * are inserted by migrations, not by a seed script or the admin.
 */
export const categories = sqliteTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  sortOrder: integer("sort_order").notNull().unique(),
});

export type CategoryRow = typeof categories.$inferSelect;

/**
 * A registry player. The integer id is assigned by each database and may
 * differ between local, preview and production; the slug is the stable key
 * that archives and URLs use. Players are never deleted.
 */
export const players = sqliteTable("players", {
  id: integer("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  /** One composed full name. */
  name: text("name").notNull(),
  clubId: text("club_id").references(() => clubs.id, { onDelete: "restrict" }),
});

export type PlayerRow = typeof players.$inferSelect;

/**
 * A player's official category history. The category in effect on a date is
 * the latest row whose `since` is on or before it; promotions and demotions
 * are derived by comparing `sort_order` with the previous row.
 *
 * `since` is a `YYYY-MM-DD` date compared as text, so the CHECK requires the
 * pattern and a real calendar date: SQLite's `date()` turns an impossible
 * day such as 2026-02-30 into another date and an impossible month into
 * NULL. `IS`, not `=`, because a CHECK that evaluates to NULL passes.
 */
export const playerCategories = sqliteTable(
  "player_categories",
  {
    playerId: integer("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
    since: text("since").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
  },
  table => [
    primaryKey({ columns: [table.playerId, table.since] }),
    check(
      "player_categories_since_date",
      sql`${table.since} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(${table.since}) IS ${table.since}`
    ),
  ]
);

export type PlayerCategoryRow = typeof playerCategories.$inferSelect;

/** A player's position per season: one per player per year. */
export const playerPositions = sqliteTable(
  "player_positions",
  {
    playerId: integer("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
    year: integer("year").notNull(),
    position: text("position", { enum: ["delantero", "zaguero"] }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.playerId, table.year] }),
    check(
      "player_positions_position",
      sql`${table.position} IN ('delantero', 'zaguero')`
    ),
  ]
);

export type PlayerPositionRow = typeof playerPositions.$inferSelect;

/**
 * People allowed into the admin. The login only authenticates; a
 * signed-in email is an admin only if it is in this table.
 *
 * Emails are stored trimmed and lowercase, so lookups compare exactly. The
 * CHECK rejects an insert that skipped that normalization, instead of storing
 * a row that would never match a login.
 */
export const admins = sqliteTable(
  "admins",
  {
    email: text("email").primaryKey(),
  },
  table => [
    check(
      "admins_email_normalized",
      sql`${table.email} = lower(trim(${table.email})) AND ${table.email} LIKE '%_@_%'`
    ),
  ]
);

export type AdminRow = typeof admins.$inferSelect;
