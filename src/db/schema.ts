import { sqliteTable, text } from "drizzle-orm/sqlite-core";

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
