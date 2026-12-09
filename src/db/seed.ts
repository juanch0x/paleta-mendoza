import type { Category, Club } from "../data/repositories/types.js";
import type { ArchivedTournament } from "../domain/archived-tournament.js";
import { FEDERATION_SCORING_RULE } from "../domain/parse-sets.js";
import { findFinishProblems } from "../domain/tournament-finish.js";
import { normalizeEmail } from "./email.js";
import { DEFAULT_TOURNAMENT_SCORING } from "./schema.js";
import { stageIdOfFase } from "./stages.js";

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

/** An archived tournament as the import reads it, with its host club. */
export type TournamentToImport = ArchivedTournament & { clubId: string };

/** Rows per `INSERT`, so each statement stays far below D1's 100 KB limit. */
export const TOURNAMENT_SEED_ROWS_PER_STATEMENT = 50;

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function insertStatements(head: string, rows: readonly string[]): string[] {
  return chunk(rows, TOURNAMENT_SEED_ROWS_PER_STATEMENT).map(
    part => `${head} VALUES\n${part.join(",\n")};\n`
  );
}

const sqlNullable = (value: string | undefined) =>
  value === undefined ? "NULL" : sqlString(value);

const tournamentIdOf = (slug: string) =>
  `(SELECT id FROM tournaments WHERE slug = ${sqlString(slug)})`;

const playerIdOf = (slug: string) =>
  `(SELECT id FROM players WHERE slug = ${sqlString(slug)})`;

/** Thrown when archives cannot be imported; lists every problem by tournament. */
export class TournamentImportError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Cannot import the archived tournaments: ${problems.join(" ")}`);
    this.name = "TournamentImportError";
  }
}

/**
 * A real `YYYY-MM-DD` date, as the `matches_scheduled_at` CHECK requires
 * (`strftime` turns 2026-02-30 into another day, so the round trip fails).
 */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/** A real `HH:MM` time, 00:00 to 23:59. */
function isClockTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return !!match && Number(match[1]) < 24 && Number(match[2]) < 60;
}

/** The problems of one archive and its pair and match rows when there are none. */
function tournamentRows(
  tournament: TournamentToImport,
  categoryIds: ReadonlyMap<string, string>,
  playerSlugs: ReadonlySet<string>
): { problems: string[]; pairRows: string[]; matchRows: string[] } {
  const problems: string[] = [];
  const tournamentId = tournamentIdOf(tournament.slug);
  const categoryIdOf = (categoria: string, where: string) => {
    const id = categoryIds.get(categoria);
    if (!id) problems.push(`${where}: the category "${categoria}" has no row.`);
    return id ?? "";
  };

  const pairs = new Map(tournament.parejas.map(pareja => [pareja.id, pareja]));
  // One pair per player per category (the `pairs_one_pair_per_player`
  // triggers), checked here so the error names the tournament.
  const pairOfPlayer = new Map<string, string>();
  const pairRows = tournament.parejas.map(pareja => {
    const categoryId = categoryIdOf(pareja.categoria, `pair ${pareja.id}`);
    for (const slug of pareja.jugadores) {
      if (!playerSlugs.has(slug))
        problems.push(`pair ${pareja.id}: the player "${slug}" has no row.`);
    }
    for (const slug of new Set(pareja.jugadores)) {
      const key = `${pareja.categoria}|${slug}`;
      const other = pairOfPlayer.get(key);
      if (other)
        problems.push(
          `pair ${pareja.id}: the player "${slug}" is already in pair ${other} of ${pareja.categoria}.`
        );
      else pairOfPlayer.set(key, pareja.id);
    }
    const [first, second] = pareja.jugadores;
    return `  (${tournamentId}, ${sqlString(categoryId)}, ${sqlNullable(pareja.zona)}, ${playerIdOf(first)}, ${playerIdOf(second)})`;
  });

  /** The pair of a side, found by tournament, category and players. */
  const sideOf = (
    partido: TournamentToImport["partidos"][number],
    side: "a" | "b",
    categoryId: string
  ) => {
    const participante = partido[side];
    if (participante.tipo !== "pareja") {
      problems.push(
        `match ${partido.id}: side ${side} is the label "${participante.label}", not a pair.`
      );
      return "NULL";
    }
    const pareja = pairs.get(participante.pareja.id);
    if (!pareja) {
      problems.push(
        `match ${partido.id}: side ${side} is the pair ${participante.pareja.id}, which the archive does not list.`
      );
      return "NULL";
    }
    if (pareja.categoria !== partido.categoria) {
      problems.push(
        `match ${partido.id}: side ${side} is the pair ${pareja.id} of ${pareja.categoria}, not ${partido.categoria}.`
      );
    }
    const [first, second] = pareja.jugadores;
    return (
      `(SELECT id FROM pairs WHERE tournament_id = ${tournamentId}` +
      ` AND category_id = ${sqlString(categoryId)}` +
      ` AND player_1_id = ${playerIdOf(first)}` +
      ` AND player_2_id = ${playerIdOf(second)})`
    );
  };

  const matchRows = tournament.partidos.map(partido => {
    const where = `match ${partido.id}`;
    const number = Number(partido.id);
    if (!/^\d+$/.test(partido.id) || !Number.isSafeInteger(number))
      problems.push(`${where}: the id is not a match number.`);
    const categoryId = categoryIdOf(partido.categoria, where);
    const stageId = stageIdOfFase(partido.fase);
    if (!stageId)
      problems.push(`${where}: the stage "${partido.fase}" has no row.`);
    if ((partido.fecha === undefined) !== (partido.hora === undefined))
      problems.push(`${where}: it has a date without a time, or the reverse.`);
    if (partido.fecha !== undefined && !isCalendarDate(partido.fecha))
      problems.push(
        `${where}: the date "${partido.fecha}" is not a real YYYY-MM-DD date.`
      );
    if (partido.hora !== undefined && !isClockTime(partido.hora))
      problems.push(
        `${where}: the time "${partido.hora}" is not a real HH:MM time.`
      );
    if (stageId === "grupo" && partido.zona === undefined)
      problems.push(`${where}: a group match needs a zone.`);
    const scheduledAt =
      partido.fecha !== undefined && partido.hora !== undefined
        ? `${partido.fecha}T${partido.hora}`
        : undefined;
    return (
      `  (${tournamentId}, ${sqlString(categoryId)}, ${sqlString(stageId ?? "")}, ${number}, ` +
      `${sqlNullable(partido.zona)}, ${sqlNullable(scheduledAt)}, ${sqlNullable(partido.nota)}, ` +
      `${sqlString(JSON.stringify(partido.sets))}, ` +
      `${sideOf(partido, "a", categoryId)}, ${sideOf(partido, "b", categoryId)})`
    );
  });

  problems.push(...findFinishProblems(tournament, FEDERATION_SCORING_RULE));
  return { problems, pairRows, matchRows };
}

/**
 * The statements that import the archived tournaments into `tournaments`,
 * `pairs` and `matches`, as `finished` with the default federation scoring.
 * Category names map to `categories.id` and the `semi` stage to `semifinal`.
 * Rows find their tournament and players by slug, and a match side its pair
 * by tournament, category and players, because integer ids are assigned by
 * each database. The archive pair ids (`1A-1`) are not stored.
 *
 * Not idempotent on purpose: the import is one-time per database (see
 * `tournamentImportRefusal`), so a second run fails on the unique slug
 * instead of skipping rows. Run the statements as one batch, so a failure
 * leaves nothing half loaded.
 *
 * Throws a `TournamentImportError` naming each tournament and every problem:
 * a category, stage or player slug with no row, a match side that is a
 * label or an unknown pair, or a failed finish check (`findFinishProblems`
 * under the federation scoring). It also checks what only the database
 * would refuse, so the error names the tournament instead of a constraint:
 * a date or time that is not real, a group match without a zone, and a
 * player in two pairs of one category.
 */
export function buildTournamentSeedStatements(
  tournaments: readonly TournamentToImport[],
  categories: readonly Category[],
  playerSlugs: Iterable<string>
): string[] {
  const categoryIds = new Map(categories.map(c => [c.name, c.id]));
  const knownPlayers = new Set(playerSlugs);
  const problems: string[] = [];
  const pairRows: string[] = [];
  const matchRows: string[] = [];

  for (const tournament of tournaments) {
    const rows = tournamentRows(tournament, categoryIds, knownPlayers);
    if (rows.problems.length > 0) {
      problems.push(
        `${tournament.slug} (${tournament.nombre}): ${rows.problems.join(" ")}`
      );
    }
    pairRows.push(...rows.pairRows);
    matchRows.push(...rows.matchRows);
  }
  if (problems.length > 0) throw new TournamentImportError(problems);

  const tournamentRowsSql = tournaments.map(
    tournament =>
      `  (${sqlString(tournament.slug)}, ${sqlString(tournament.nombre)}, ${sqlString(tournament.clubId)}, 'finished', ${sqlString(DEFAULT_TOURNAMENT_SCORING)})`
  );

  return [
    ...insertStatements(
      "INSERT INTO tournaments (slug, name, club_id, status, scoring)",
      tournamentRowsSql
    ),
    ...insertStatements(
      "INSERT INTO pairs (tournament_id, category_id, zone, player_1_id, player_2_id)",
      pairRows
    ),
    ...insertStatements(
      "INSERT INTO matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, note, sets, side_a_pair_id, side_b_pair_id)",
      matchRows
    ),
  ];
}

/** `buildTournamentSeedStatements` as one SQL file for `wrangler d1 execute --file`. */
export function buildTournamentSeedSql(
  tournaments: readonly TournamentToImport[],
  categories: readonly Category[],
  playerSlugs: Iterable<string>
): string {
  return buildTournamentSeedStatements(
    tournaments,
    categories,
    playerSlugs
  ).join("\n");
}

/**
 * Why the one-time tournament import must not run against a database whose
 * `tournaments` table already has `existingTournaments` rows, or `undefined`
 * when it may. After a first import the admin may correct a finished
 * tournament by hand; a re-run would bring the archive back next to it.
 */
export function tournamentImportRefusal(
  existingTournaments: number
): string | undefined {
  if (existingTournaments === 0) return undefined;
  return (
    `Refusing to import: tournaments already has ${existingTournaments} rows. ` +
    "The tournament import is one-time per database; it only loads into an " +
    "empty tournaments table."
  );
}
