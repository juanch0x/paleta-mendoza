import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
