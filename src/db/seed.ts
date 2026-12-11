import type { Club } from "../data/repositories/types.js";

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
