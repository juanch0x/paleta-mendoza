import type { Club } from "../data/repositories/types.js";
import { normalizeEmail } from "./email.js";

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * SQL that inserts the given clubs into the `clubs` table.
 *
 * Idempotent: a club whose slug already exists is left untouched, so running
 * the seed again never overwrites a club edited later in the admin.
 */
export function buildClubSeedSql(clubs: readonly Club[]): string {
  if (clubs.length === 0) return "";

  const rows = clubs
    .map(
      club =>
        `  (${sqlString(club.id)}, ${sqlString(club.name)}, ${sqlString(club.logoPath)})`
    )
    .join(",\n");

  return `INSERT INTO clubs (id, name, logo_path) VALUES\n${rows}\nON CONFLICT (id) DO NOTHING;\n`;
}

/**
 * SQL that adds one admin. The email comes from the command line, never from
 * the repo, and is stored normalized (trimmed, lowercase).
 *
 * Idempotent: adding an existing admin again changes nothing.
 */
export function buildAdminSeedSql(email: string): string {
  const normalized = normalizeEmail(email);
  if (!normalized) throw new Error("Not a valid email address.");

  return `INSERT INTO admins (email) VALUES (${sqlString(normalized)})\nON CONFLICT (email) DO NOTHING;\n`;
}
