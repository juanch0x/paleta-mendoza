import { playerFile } from "../data/player-files.js";
import type { Category, Club } from "../data/repositories/types.js";
import type { Player } from "../domain/player.js";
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

/** Rows per `INSERT`, so each statement stays far below D1's 100 KB limit. */
export const PLAYER_SEED_ROWS_PER_STATEMENT = 50;

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function insertStatements(
  head: string,
  rows: readonly string[],
  conflict: string
): string[] {
  return chunk(rows, PLAYER_SEED_ROWS_PER_STATEMENT).map(
    part => `${head} VALUES\n${part.join(",\n")}\nON CONFLICT ${conflict};\n`
  );
}

const playerIdBySlug = (slug: string) =>
  `(SELECT id FROM players WHERE slug = ${sqlString(slug)})`;

/**
 * The statements that import the player registry into `players`,
 * `player_categories` and `player_positions`, in that order. Category names
 * are mapped to `categories.id`; `club_id` is NULL (the JSON files have no
 * club) and aliases are not imported.
 *
 * Idempotent: every insert does nothing on conflict, so running it again
 * changes nothing and never overwrites a row edited later in the admin.
 * Child rows find their player by slug, because integer ids are assigned by
 * each database. Statements hold no bound parameters and at most
 * `PLAYER_SEED_ROWS_PER_STATEMENT` rows, within D1's limits.
 *
 * Throws, naming the player's file, when a category name has no row in
 * `categories`.
 */
export function buildPlayerSeedStatements(
  players: readonly Player[],
  categories: readonly Category[]
): string[] {
  const categoryIds = new Map(categories.map(c => [c.name, c.id]));
  const categoryRows: string[] = [];
  const positionRows: string[] = [];

  for (const player of players) {
    for (const entry of player.categorias ?? []) {
      const categoryId = categoryIds.get(entry.categoria);
      if (!categoryId) {
        throw new Error(
          `${playerFile(player.id)}: the category "${entry.categoria}" has no row in categories.`
        );
      }
      categoryRows.push(
        `  (${playerIdBySlug(player.id)}, ${sqlString(entry.desde)}, ${sqlString(categoryId)})`
      );
    }
    for (const entry of player.posiciones ?? []) {
      positionRows.push(
        `  (${playerIdBySlug(player.id)}, ${Number(entry.anio)}, ${sqlString(entry.posicion)})`
      );
    }
  }

  const playerRows = players.map(
    player =>
      `  (${sqlString(player.id)}, ${sqlString(player.nombreOficial)}, NULL)`
  );

  return [
    ...insertStatements(
      "INSERT INTO players (slug, name, club_id)",
      playerRows,
      "(slug) DO NOTHING"
    ),
    ...insertStatements(
      "INSERT INTO player_categories (player_id, since, category_id)",
      categoryRows,
      "(player_id, since) DO NOTHING"
    ),
    ...insertStatements(
      "INSERT INTO player_positions (player_id, year, position)",
      positionRows,
      "(player_id, year) DO NOTHING"
    ),
  ];
}

/** `buildPlayerSeedStatements` as one SQL file for `wrangler d1 execute --file`. */
export function buildPlayerSeedSql(
  players: readonly Player[],
  categories: readonly Category[]
): string {
  return buildPlayerSeedStatements(players, categories).join("\n");
}

/** What the archive check needs from an archived tournament. */
export type ArchivedPairs = {
  slug: string;
  parejas: readonly { id: string; jugadores?: readonly string[] }[];
};

/**
 * Throws when an archived pair references a player id that is not in the
 * registry, naming every such pair, so the import never leaves an archive
 * pointing at a player that D1 does not have.
 */
export function assertArchivedPlayersInRegistry(
  players: readonly Player[],
  archives: readonly ArchivedPairs[]
): void {
  const ids = new Set(players.map(player => player.id));
  const missing = archives.flatMap(archive =>
    archive.parejas.flatMap(pareja =>
      (pareja.jugadores ?? [])
        .filter(id => !ids.has(id))
        .map(id => `${archive.slug} pair ${pareja.id}: ${id}`)
    )
  );
  if (missing.length > 0) {
    throw new Error(
      `Archived pairs reference players missing from the registry: ${missing.join("; ")}.`
    );
  }
}

/**
 * Whether the one-time player import may run against a database that
 * already has `existingPlayers` rows in `players`.
 *
 * The import only skips rows whose keys still match the JSON. Once the admin
 * edits a player, a re-run inserts stale rows: a changed slug comes back as
 * a second player, a changed `since` or a deleted category or position row
 * comes back too. So it runs only on an empty `players` table, unless the
 * caller passes `allowExisting` on purpose.
 */
export function playerImportRefusal(
  existingPlayers: number,
  allowExisting: boolean
): string | undefined {
  if (existingPlayers === 0 || allowExisting) return undefined;
  return (
    `Refusing to import: players already has ${existingPlayers} rows. ` +
    "The player import is one-time: after admin edits, a re-run re-inserts " +
    "stale rows (a renamed slug becomes a duplicate player; a changed or " +
    "deleted category or position row comes back). Pass --allow-existing " +
    "only if you know no row was edited."
  );
}
