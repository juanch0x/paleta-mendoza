import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  ne,
  not,
  notExists,
  sql,
  type SQL,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { alias, SQLiteSyncDialect } from "drizzle-orm/sqlite-core";

import type { ClubId } from "../clubs.js";
import {
  categories,
  clubs,
  matches,
  pairs,
  playerCategories,
  playerPositions,
  players,
  stages,
  tournamentOperators,
  tournaments,
  unofficialCategories,
  unofficialMatches,
  unofficialPairs,
  unofficialTournaments,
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
import type { ScoringRule } from "../../domain/parse-sets.js";
import {
  resultUnderScoring,
  resultUnderUnreadableScoring,
} from "../../domain/resolver.js";
import {
  parseStoredScoring,
  scoringRuleOf,
  serializeScoring,
} from "../../domain/tournament-scoring.js";
import type {
  Pareja,
  Participante,
  PartidoResuelto,
  SetScore,
} from "../../domain/types.js";
import type { AnnualTableEntry } from "../../domain/annual-table.js";
import type { PairRecord } from "../../domain/player-record.js";
import type {
  ArchivedTournamentRepository,
  LiveTournamentRepository,
  ArchiveRecord,
  Category,
  CategoryRepository,
  ClubAdminRepository,
  ClubRepository,
  EventoCategory,
  PublishedEventoRepository,
  PublishedTournamentRepository,
  MatchAdminRepository,
  MatchGuard,
  PairAdminRepository,
  PairWrite,
  PlayerAdminRepository,
  PlayerRepository,
  PublicPageReads,
  PublicTournamentRepository,
  TournamentAdminRepository,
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
 * Federation tournaments as the admin reads and writes them in the D1
 * `tournaments` table, any status, with their host club's name. "Has
 * results" means a match of the tournament has `sets`. The edits put their
 * rule in the `WHERE` of the `UPDATE` (not finished; a draft without
 * results for the scoring), so a status change or a result loaded between
 * the page's check and the write cannot slip through.
 */
export function createD1TournamentAdminRepository(
  database: D1Database
): TournamentAdminRepository {
  const db = drizzle(database);
  const entry = {
    slug: tournaments.slug,
    name: tournaments.name,
    clubId: tournaments.clubId,
    clubName: clubs.name,
    status: tournaments.status,
  };
  const withResults = exists(
    db
      .select({ one: sql`1` })
      .from(matches)
      .where(
        and(eq(matches.tournamentId, tournaments.id), isNotNull(matches.sets))
      )
  );

  // The assigned operators' ids as one JSON array, read through the
  // primary key's (tournament_id, user_id) index: as many rows as there
  // are operators assigned, usually one or two.
  const operatorIds = sql<string>`(SELECT json_group_array(${tournamentOperators.userId})
    FROM ${tournamentOperators}
    WHERE ${tournamentOperators.tournamentId} = ${tournaments.id})`;
  const notFinishedId = (slug: string) =>
    sql`(SELECT id FROM tournaments WHERE slug = ${slug} AND status <> 'finished')`;

  return {
    async list() {
      return db
        .select(entry)
        .from(tournaments)
        .innerJoin(clubs, eq(clubs.id, tournaments.clubId))
        .orderBy(desc(tournaments.id));
    },
    async listAssignedTo(userId) {
      // Through `tournament_operators_user_id_idx`, then each tournament
      // by its primary key: only the operator's own rows are read.
      return db
        .select(entry)
        .from(tournamentOperators)
        .innerJoin(
          tournaments,
          eq(tournaments.id, tournamentOperators.tournamentId)
        )
        .innerJoin(clubs, eq(clubs.id, tournaments.clubId))
        .where(
          and(
            eq(tournamentOperators.userId, userId),
            inArray(tournaments.status, ["draft", "in_progress"])
          )
        )
        .orderBy(desc(tournaments.id));
    },
    async slugs() {
      const rows = await db
        .select({ slug: tournaments.slug })
        .from(tournaments);
      return rows.map(row => row.slug);
    },
    async get(slug) {
      const [row] = await db
        .select({
          ...entry,
          scoring: tournaments.scoring,
          hasResults: sql<number>`${withResults}`,
          operatorIds,
          delayMinutes: tournaments.delayMinutes,
          notice: tournaments.notice,
          noticeUpdatedAt: tournaments.noticeUpdatedAt,
        })
        .from(tournaments)
        .innerJoin(clubs, eq(clubs.id, tournaments.clubId))
        .where(eq(tournaments.slug, slug))
        .limit(1);
      if (!row) return undefined;
      return {
        ...row,
        scoring: parseStoredScoring(row.scoring),
        hasResults: Boolean(row.hasResults),
        operatorIds: parseOperatorIds(row.operatorIds),
      };
    },
    async assignOperator({ slug, userId }) {
      // One guarded statement: the tournament must not be finished, and
      // the primary key turns a second assignment into nothing written.
      // (`WHERE true`: SQLite needs a WHERE before an upsert's ON CONFLICT
      // after a SELECT.) An id that is not a user is refused by the
      // foreign key: nothing written, said apart so the caller can tell.
      try {
        const rows = await db.all(sql`
          INSERT INTO tournament_operators (tournament_id, user_id)
          SELECT t.id, ${userId} FROM ${notFinishedId(slug)} AS t
          WHERE true
          ON CONFLICT (tournament_id, user_id) DO NOTHING
          RETURNING tournament_id`);
        return rows.length ? "assigned" : "not-assigned";
      } catch (error) {
        // The only constraint this statement can break is the user's
        // foreign key: the tournament id comes from the SELECT itself.
        if (isConstraintError(error)) return "unknown-operator";
        throw error;
      }
    },
    async removeOperator({ slug, userId }) {
      const rows = await db.all(sql`
        DELETE FROM tournament_operators
        WHERE tournament_id = ${notFinishedId(slug)} AND user_id = ${userId}
        RETURNING tournament_id`);
      return rows.length ? "removed" : "not-removed";
    },
    async create(tournament) {
      // The unique slug decides, so two saves racing for it cannot both win.
      const inserted = await db
        .insert(tournaments)
        .values({
          slug: tournament.slug,
          name: tournament.name,
          clubId: tournament.clubId,
          status: "draft",
          scoring: serializeScoring(tournament.scoring),
        })
        .onConflictDoNothing({ target: tournaments.slug })
        .returning({ id: tournaments.id });
      return inserted.length ? "created" : "duplicate";
    },
    async updateDetails(tournament) {
      const updated = await db
        .update(tournaments)
        .set({ name: tournament.name, clubId: tournament.clubId })
        .where(
          and(
            eq(tournaments.slug, tournament.slug),
            ne(tournaments.status, "finished")
          )
        )
        .returning({ id: tournaments.id });
      return updated.length ? "updated" : "not-editable";
    },
    async updateScoring(tournament) {
      // One batch (D1 runs it as one transaction): first the results go,
      // only while the draft has exactly the count the admin confirmed (an
      // uncorrelated subquery, so it is counted once, before any row
      // changes), then the scoring, only once no result is left. A count
      // that changed in between leaves both untouched, unless no result is
      // left at all: then only the scoring changes, and `deleted` is 0.
      const [deleted, updated] = await db.batch([
        db
          .update(matches)
          .set({
            sets: null,
            version: sql`${matches.version} + 1`,
            updatedBy: tournament.updatedBy,
            updatedAt: UPDATED_AT_NOW,
          })
          .where(
            and(
              isNotNull(matches.sets),
              eq(
                matches.tournamentId,
                sql`(SELECT t.id FROM tournaments AS t
                  WHERE t.slug = ${tournament.slug} AND t.status = 'draft'
                    AND (SELECT count(*) FROM matches AS r
                      WHERE r.tournament_id = t.id AND r.sets IS NOT NULL)
                      = ${tournament.expectedResults})`
              )
            )
          )
          .returning({ id: matches.id }),
        db
          .update(tournaments)
          .set({ scoring: serializeScoring(tournament.scoring) })
          .where(
            and(
              eq(tournaments.slug, tournament.slug),
              eq(tournaments.status, "draft"),
              not(withResults)
            )
          )
          .returning({ id: tournaments.id }),
      ]);
      return updated.length ? { deleted: deleted.length } : "not-editable";
    },
    async inProgress() {
      // The partial unique index `tournaments_single_in_progress` holds at
      // most one row, and this read uses it.
      const [row] = await db
        .select({ slug: tournaments.slug, name: tournaments.name })
        .from(tournaments)
        .where(eq(tournaments.status, "in_progress"))
        .limit(1);
      return row;
    },
    async start(slug) {
      try {
        const rows = await db.all(sql`
          UPDATE tournaments SET status = 'in_progress'
          WHERE slug = ${slug} AND status = 'draft'
            AND EXISTS (SELECT 1 FROM pairs
              WHERE pairs.tournament_id = tournaments.id)
            AND EXISTS (SELECT 1 FROM matches
              WHERE matches.tournament_id = tournaments.id)
          RETURNING id`);
        return rows.length ? "started" : "not-startable";
      } catch (error) {
        // Another start landed first: the index allows one in progress.
        if (isSingleInProgressError(error)) return "busy";
        throw error;
      }
    },
    async finish(slug) {
      // The finish rules a concurrent edit can break, checked again in the
      // write, as `finishProblems` (src/domain/tournament-finish.ts) checks
      // them: at least one pair and one match, no match without a result,
      // and a final in every category of the pairs and of the matches. (A
      // result's validity under the scoring cannot change while in
      // progress: each result is checked against it when saved, and the
      // scoring is locked.)
      const hasFinal = (category: SQL) => sql`EXISTS (SELECT 1 FROM matches AS f
        WHERE f.tournament_id = tournaments.id
          AND f.category_id = ${category}
          AND f.stage_id = ${FINAL_STAGE_ID})`;
      const rows = await db.all(sql`
        UPDATE tournaments SET
          status = 'finished',
          delay_minutes = NULL,
          notice = NULL,
          notice_updated_at = NULL
        WHERE slug = ${slug} AND status = 'in_progress'
          AND EXISTS (SELECT 1 FROM pairs AS p
            WHERE p.tournament_id = tournaments.id)
          AND EXISTS (SELECT 1 FROM matches AS m
            WHERE m.tournament_id = tournaments.id)
          AND NOT EXISTS (SELECT 1 FROM matches AS m
            WHERE m.tournament_id = tournaments.id AND m.sets IS NULL)
          AND NOT EXISTS (SELECT 1 FROM pairs AS p
            WHERE p.tournament_id = tournaments.id
              AND NOT ${hasFinal(sql`p.category_id`)})
          AND NOT EXISTS (SELECT 1 FROM matches AS m
            WHERE m.tournament_id = tournaments.id
              AND NOT ${hasFinal(sql`m.category_id`)})
        RETURNING id`);
      return rows.length ? "finished" : "not-finishable";
    },
    async updateLiveStatus(tournament) {
      const rows = await db
        .update(tournaments)
        .set({
          delayMinutes: tournament.delayMinutes,
          notice: tournament.notice,
          noticeUpdatedAt: tournament.noticeUpdatedAt,
        })
        .where(
          and(
            eq(tournaments.slug, tournament.slug),
            eq(tournaments.status, "in_progress")
          )
        )
        .returning({ id: tournaments.id });
      return rows.length ? "updated" : "not-in-progress";
    },
    async clearNotice(slug) {
      const rows = await db
        .update(tournaments)
        .set({ notice: null, noticeUpdatedAt: null })
        .where(
          and(eq(tournaments.slug, slug), eq(tournaments.status, "in_progress"))
        )
        .returning({ id: tournaments.id });
      return rows.length ? "cleared" : "not-in-progress";
    },
    async returnToDraft(slug) {
      // The delay and the notice go too, as on finish: a stale notice must
      // not come back, with its old time, when the tournament starts again.
      const rows = await db
        .update(tournaments)
        .set({
          status: "draft",
          delayMinutes: null,
          notice: null,
          noticeUpdatedAt: null,
        })
        .where(
          and(eq(tournaments.slug, slug), eq(tournaments.status, "in_progress"))
        )
        .returning({ id: tournaments.id });
      return rows.length ? "returned" : "not-in-progress";
    },
  };
}

/** The stage id of a final (`stages`, drizzle/0006_seed_stages.sql). */
const FINAL_STAGE_ID = "final";

/**
 * The assigned operators' ids from their `json_group_array`. Anything but
 * an array of strings is no operator at all: the check fails closed.
 */
export function parseOperatorIds(stored: unknown): string[] {
  if (typeof stored !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

/**
 * The `updated_at` of a write, to the millisecond: a newest match deleted
 * and created again reuses its id, version 1 and number, so `updated_at` is
 * what tells them apart.
 */
const UPDATED_AT_NOW = sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/**
 * The stamp of a finished tournament (issue 30, `FinishedTournamentState`):
 * its matches' count, version sum and latest `updated_at` (every match
 * write bumps the version and stamps the time, so any insert, update or
 * delete changes it), and its pairs' count with each pair's category (all
 * the finish checks read of a pair). Computed by the same SQL when read
 * and when written, so equal stamps mean the same state.
 */
const finishedStamp = (tournamentId: SQL) => sql`(
  (SELECT count(*) || ':' || coalesce(sum(sm.version), 0) || ':' || coalesce(max(sm.updated_at), '')
    FROM matches AS sm WHERE sm.tournament_id = ${tournamentId})
  || '|' ||
  (SELECT count(*) || ':' || coalesce(group_concat(sp.id || '=' || sp.category_id, ','), '')
    FROM pairs AS sp WHERE sp.tournament_id = ${tournamentId}))`;

/**
 * The id of the tournament a pair or match write may change: one that is
 * not finished; or, with `stamp` (a correction, issue 30), one that is
 * finished and still has that stamp.
 */
const writableTournament = (slug: string, stamp: string | undefined) =>
  stamp === undefined
    ? sql`(SELECT id FROM tournaments WHERE slug = ${slug} AND status <> 'finished')`
    : sql`(SELECT id FROM tournaments WHERE slug = ${slug} AND status = 'finished'
        AND ${finishedStamp(sql`tournaments.id`)} = ${stamp})`;

/**
 * Whether a D1 error is the partial unique index
 * `tournaments_single_in_progress` refusing a second tournament in
 * progress, looking through the causes that Drizzle wraps it in.
 */
export function isSingleInProgressError(error: unknown): boolean {
  for (let cause = error, depth = 0; cause && depth < 5; depth++) {
    const message = cause instanceof Error ? cause.message : String(cause);
    if (/UNIQUE constraint failed: tournaments\.status/i.test(message))
      return true;
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  return false;
}

/**
 * Whether a D1 error is one of the store's own rules refusing a write (a
 * CHECK, UNIQUE, NOT NULL or foreign key constraint, or the pair triggers of
 * drizzle/0007_pairs_player_rules.sql), looking through the causes that
 * Drizzle wraps it in.
 */
export function isConstraintError(error: unknown): boolean {
  for (let cause = error, depth = 0; cause && depth < 5; depth++) {
    const message = cause instanceof Error ? cause.message : String(cause);
    if (/constraint failed|pairs_one_pair_per_player/i.test(message))
      return true;
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  return false;
}

/**
 * The pairs of a federation tournament as the admin reads and writes them
 * in the D1 `pairs` table, with their players' current registry names.
 * Players are written by slug; the adapter turns them into the integer ids.
 * A write puts its rule in the statement itself (the tournament exists and
 * is not finished; on an update, the pair is in that tournament, when its
 * category changes no match uses it, and when `expectedResults` is given
 * its matches still have exactly that many results), and the constraints
 * (one pair per player per category, the unordered unique index, the
 * composite foreign key from `matches`) turn a race into `"conflict"`.
 */
export function createD1PairAdminRepository(
  database: D1Database
): PairAdminRepository {
  const db = drizzle(database);
  const player1 = alias(players, "player_1");
  const player2 = alias(players, "player_2");
  const usedByMatches = exists(
    db
      .select({ one: sql`1` })
      .from(matches)
      .where(
        sql`${matches.sideAPairId} = ${pairs.id} OR ${matches.sideBPairId} = ${pairs.id}`
      )
  );
  const resultCount = sql`(SELECT count(*) FROM matches WHERE (matches.side_a_pair_id = ${pairs.id} OR matches.side_b_pair_id = ${pairs.id}) AND matches.sets IS NOT NULL)`;
  // A group match (one with a zone) with a result fixes the pair's zone.
  const zoneHasResults = sql`EXISTS (SELECT 1 FROM matches WHERE (matches.side_a_pair_id = ${pairs.id} OR matches.side_b_pair_id = ${pairs.id}) AND matches.sets IS NOT NULL AND matches.zone IS NOT NULL)`;
  // An operator's write (`onlyInDraft`) also needs the tournament still in
  // draft (issue 26): one started meanwhile does not take it.
  const editableTournament = (pair: PairWrite) =>
    pair.onlyInDraft
      ? sql`(SELECT id FROM tournaments WHERE slug = ${pair.tournamentSlug} AND status = 'draft')`
      : writableTournament(pair.tournamentSlug, pair.finishedStamp);
  const playerId = (slug: string) =>
    sql`(SELECT id FROM players WHERE slug = ${slug})`;

  /** Runs a guarded write: its returned rows, or `conflict` on a constraint. */
  async function write(statement: SQL): Promise<unknown[] | "conflict"> {
    try {
      return await db.all(statement);
    } catch (error) {
      if (isConstraintError(error)) return "conflict";
      throw error;
    }
  }

  return {
    async list(tournamentSlug, categoryId) {
      const rows = await db
        .select({
          id: pairs.id,
          categoryId: pairs.categoryId,
          zone: pairs.zone,
          slug1: sql<string>`${player1.slug}`.as("slug_1"),
          name1: sql<string>`${player1.name}`.as("name_1"),
          slug2: sql<string>`${player2.slug}`.as("slug_2"),
          name2: sql<string>`${player2.name}`.as("name_2"),
          usedByMatches: sql<number>`${usedByMatches}`.as("used_by_matches"),
          resultCount: sql<number>`${resultCount}`.as("result_count"),
          zoneHasResults: sql<number>`${zoneHasResults}`.as("zone_has_results"),
        })
        .from(pairs)
        .innerJoin(tournaments, eq(tournaments.id, pairs.tournamentId))
        .innerJoin(player1, eq(player1.id, pairs.player1Id))
        .innerJoin(player2, eq(player2.id, pairs.player2Id))
        .where(
          and(
            eq(tournaments.slug, tournamentSlug),
            categoryId === undefined
              ? undefined
              : eq(pairs.categoryId, categoryId)
          )
        )
        .orderBy(asc(pairs.id));
      return rows.map(row => ({
        id: row.id,
        categoryId: row.categoryId,
        zone: row.zone,
        player1: { slug: row.slug1, name: row.name1 },
        player2: { slug: row.slug2, name: row.name2 },
        usedByMatches: Boolean(row.usedByMatches),
        resultCount: Number(row.resultCount),
        zoneHasResults: Boolean(row.zoneHasResults),
      }));
    },
    async categoryCounts(tournamentSlug) {
      return db
        .select({
          categoryId: pairs.categoryId,
          count: sql<number>`count(*)`.mapWith(Number),
        })
        .from(pairs)
        .innerJoin(tournaments, eq(tournaments.id, pairs.tournamentId))
        .where(eq(tournaments.slug, tournamentSlug))
        .groupBy(pairs.categoryId);
    },
    async players() {
      const rows = await db
        .select({
          slug: players.slug,
          name: sql<string>`${players.name}`.as("player_name"),
          clubName: sql<string | null>`${clubs.name}`.as("club_name"),
        })
        .from(players)
        .leftJoin(clubs, eq(clubs.id, players.clubId));
      return rows
        .map(({ slug, name, clubName }) => ({
          slug,
          name,
          ...(clubName && { clubName }),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "es"));
    },
    async categories() {
      return createD1CategoryRepository(database).list();
    },
    async create(pair) {
      const rows = await write(sql`
        INSERT INTO pairs (tournament_id, category_id, zone, player_1_id, player_2_id)
        SELECT t.id, ${pair.categoryId}, ${pair.zone}, ${playerId(pair.player1)}, ${playerId(pair.player2)}
        FROM ${editableTournament(pair)} AS t
        RETURNING id`);
      if (rows === "conflict") return "conflict";
      return rows.length ? "created" : "not-editable";
    },
    async update(pair) {
      const rows = await write(sql`
        UPDATE pairs SET
          category_id = ${pair.categoryId},
          zone = ${pair.zone},
          player_1_id = ${playerId(pair.player1)},
          player_2_id = ${playerId(pair.player2)}
        WHERE id = ${pair.id}
          AND tournament_id = ${editableTournament(pair)}
          AND (category_id = ${pair.categoryId} OR NOT ${usedByMatches})
          AND (zone IS ${pair.zone} OR NOT ${zoneHasResults})
          ${
            pair.expectedResults === undefined
              ? sql``
              : sql`AND ${resultCount} = ${pair.expectedResults}`
          }
        RETURNING id`);
      if (rows === "conflict") return "conflict";
      return rows.length ? "updated" : "not-editable";
    },
  };
}

/**
 * The matches of a federation tournament as the admin reads and writes them
 * in the D1 `matches` table, with each side's pair named from the registry
 * ("Ana Díaz / Beto Paz"). The list is one query (the matches page builds
 * its filters and its list from it); the summary reads one row of counts.
 * A write puts its rule in the statement itself (the tournament exists and
 * is not finished; on an update or a delete, the match is in that
 * tournament and still has the version, `updated_at` and number the form saw; a delete only while
 * it has no result), sets `updated_by` and `updated_at` and bumps
 * `version` (a new match starts at 1, with the next number of its
 * tournament; an edit keeps the number). The constraints (the unique
 * number, the composite foreign keys to `pairs`, the CHECKs) turn a race
 * into `"conflict"`, and so does a time another match of the tournament
 * took meanwhile (`timeFree`).
 */
/** How many match ids one "unreadable sets" log line names at most. */
const UNREADABLE_IDS_LOGGED = 10;

export function createD1MatchAdminRepository(
  database: D1Database,
  // eslint-disable-next-line no-console -- server log, read in Workers Logs
  log: (message: string) => void = message => console.error(message)
): MatchAdminRepository {
  const db = drizzle(database);
  const editableTournament = (slug: string, stamp?: string) =>
    writableTournament(slug, stamp);
  const now = UPDATED_AT_NOW;
  // Still the match the form saw (types.ts, `MatchGuard`). `IS`, since an
  // imported match has no `updated_at`.
  const guard = (match: MatchGuard) =>
    sql`version = ${match.expectedVersion} AND updated_at IS ${match.expectedUpdatedAt} AND number = ${match.expectedNumber}`;

  /**
   * No other match of tournament `tournamentId` at `scheduledAt` (any
   * category; no time never clashes; `exceptId` is the match itself). The
   * write-time guard of `sameTimeMatch` in src/domain/match-validation.ts,
   * the V1 single-court rule: no UNIQUE index, so it can become "same time
   * and same court" here when a court column appears. It uses
   * `matches_tournament_scheduled_at_idx`.
   */
  const timeFree = (
    tournamentId: SQL,
    scheduledAt: string | null,
    exceptId?: SQL
  ) =>
    sql`NOT EXISTS (SELECT 1 FROM matches AS other
      WHERE other.tournament_id = ${tournamentId}
        AND other.scheduled_at = ${scheduledAt}
        ${exceptId ? sql`AND other.id <> ${exceptId}` : sql``})`;

  /**
   * After a guarded write changed no row: `conflict` when the tournament is
   * still editable (and, for an edit, the match is still what the form saw)
   * but another match holds the time, else `not-editable`. Only on that
   * rare path, so the page re-runs its checks and names the match.
   */
  async function refusedFor(
    tournamentSlug: string,
    scheduledAt: string | null,
    edited?: { id: number } & MatchGuard
  ): Promise<"conflict" | "not-editable"> {
    const rows = await db.all<{ taken: number }>(sql`
      SELECT 1 AS taken FROM ${editableTournament(tournamentSlug)} AS t
      WHERE NOT ${timeFree(sql`t.id`, scheduledAt, edited ? sql`${edited.id}` : undefined)}
        ${
          edited
            ? sql`AND EXISTS (SELECT 1 FROM matches
                WHERE id = ${edited.id} AND tournament_id = t.id
                  AND ${guard(edited)})`
            : sql``
        }`);
    return rows.length ? "conflict" : "not-editable";
  }

  /** Runs a guarded write: its returned rows, or `conflict` on a constraint. */
  async function write<T>(statement: SQL): Promise<T[] | "conflict"> {
    try {
      return await db.all<T>(statement);
    } catch (error) {
      if (isConstraintError(error)) return "conflict";
      throw error;
    }
  }

  type ListRow = {
    id: number;
    number: number;
    categoryId: string;
    stageId: string;
    zone: string | null;
    scheduledAt: string | null;
    note: string | null;
    sets: string | null;
    version: number;
    updatedAt: string | null;
    sideAId: number | null;
    sideAName: string | null;
    sideBId: number | null;
    sideBName: string | null;
  };
  const side = (id: number | null, name: string | null) =>
    id === null ? null : { pairId: id, name: name ?? "" };
  /**
   * A match's stored sets. Scores stored as text ("6") are read as numbers,
   * as elsewhere. A row that is not a list of pairs reads as no result (the
   * screen can then write a good one); its id goes in `unreadable`, which
   * the read logs once ({@link logUnreadable}).
   */
  const setsOf = (
    id: number,
    stored: string | null,
    unreadable: number[]
  ): [number, number][] | null => {
    if (stored === null) return null;
    try {
      const sets: unknown = JSON.parse(stored);
      if (
        Array.isArray(sets) &&
        sets.every(set => Array.isArray(set) && set.length === 2)
      ) {
        const read = (sets as [unknown, unknown][]).map(
          ([a, b]): [number, number] => [Number(a), Number(b)]
        );
        if (read.flat().every(Number.isFinite)) return read;
      }
    } catch {
      // Counted below.
    }
    unreadable.push(id);
    return null;
  };
  /** One line per read: how many matches had unreadable sets, and which. */
  const logUnreadable = (unreadable: readonly number[]) => {
    if (!unreadable.length) return;
    const shown = [...unreadable]
      .sort((a, b) => a - b)
      .slice(0, UNREADABLE_IDS_LOGGED)
      .join(", ");
    const more = unreadable.length > UNREADABLE_IDS_LOGGED ? ", …" : "";
    log(
      `Matches admin: ${unreadable.length} match(es) with unreadable sets, read as no result (ids ${shown}${more})`
    );
  };

  /** The columns of a match as the admin reads it, with its side names. */
  const entryColumns = sql`m.id AS id, m.number AS number,
    m.category_id AS categoryId, m.stage_id AS stageId, m.zone AS zone,
    m.scheduled_at AS scheduledAt, m.note AS note, m.sets AS sets,
    m.version AS version, m.updated_at AS updatedAt,
    m.side_a_pair_id AS sideAId, a1.name || ' / ' || a2.name AS sideAName,
    m.side_b_pair_id AS sideBId, b1.name || ' / ' || b2.name AS sideBName`;
  const entryJoins = sql`JOIN tournaments AS t ON t.id = m.tournament_id
    LEFT JOIN pairs AS pa ON pa.id = m.side_a_pair_id
    LEFT JOIN players AS a1 ON a1.id = pa.player_1_id
    LEFT JOIN players AS a2 ON a2.id = pa.player_2_id
    LEFT JOIN pairs AS pb ON pb.id = m.side_b_pair_id
    LEFT JOIN players AS b1 ON b1.id = pb.player_1_id
    LEFT JOIN players AS b2 ON b2.id = pb.player_2_id`;
  const entryOf = (row: ListRow, unreadable: number[]) => ({
    id: row.id,
    number: row.number,
    categoryId: row.categoryId,
    stageId: row.stageId,
    zone: row.zone,
    scheduledAt: row.scheduledAt,
    note: row.note,
    sideA: side(row.sideAId, row.sideAName),
    sideB: side(row.sideBId, row.sideBName),
    sets: setsOf(row.id, row.sets, unreadable),
    version: row.version,
    updatedAt: row.updatedAt,
  });

  return {
    async list(tournamentSlug) {
      const rows = await db.all<ListRow>(sql`
        SELECT ${entryColumns}
        FROM matches AS m
        ${entryJoins}
        WHERE t.slug = ${tournamentSlug}
        ORDER BY m.scheduled_at IS NULL, m.scheduled_at, m.number`);
      const unreadable: number[] = [];
      const entries = rows.map(row => entryOf(row, unreadable));
      logUnreadable(unreadable);
      return entries;
    },
    async get(tournamentSlug, id) {
      const [row] = await db.all<
        ListRow & { categoryName: string; stageName: string }
      >(sql`
        SELECT ${entryColumns}, c.name AS categoryName, s.name AS stageName
        FROM matches AS m
        ${entryJoins}
        JOIN categories AS c ON c.id = m.category_id
        JOIN stages AS s ON s.id = m.stage_id
        WHERE t.slug = ${tournamentSlug} AND m.id = ${id}`);
      if (!row) return undefined;
      const unreadable: number[] = [];
      const entry = {
        ...entryOf(row, unreadable),
        categoryName: row.categoryName,
        stageName: row.stageName,
      };
      logUnreadable(unreadable);
      return entry;
    },
    async facts(tournamentSlug) {
      const rows = await db.all<{
        id: number;
        number: number;
        categoryId: string;
        scheduledAt: string | null;
        sets: string | null;
        ready: number;
      }>(sql`
        SELECT m.id AS id, m.number AS number, m.category_id AS categoryId,
          m.scheduled_at AS scheduledAt, m.sets AS sets,
          (m.side_a_pair_id IS NOT NULL AND m.side_b_pair_id IS NOT NULL) AS ready
        FROM matches AS m
        JOIN tournaments AS t ON t.id = m.tournament_id
        WHERE t.slug = ${tournamentSlug}`);
      const unreadable: number[] = [];
      const facts = rows.map(row => ({
        id: row.id,
        number: row.number,
        categoryId: row.categoryId,
        scheduledAt: row.scheduledAt,
        sets: setsOf(row.id, row.sets, unreadable),
        ready: Boolean(row.ready),
      }));
      logUnreadable(unreadable);
      return facts;
    },
    // A result write is one conditional statement, guarded as the match
    // edits are (`guard`: a reused id never takes a result meant for the
    // deleted match), and it stamps `updated_at` with the same clock.
    async saveResult(result) {
      // The scoring compared as JSON values (`bestOf` and the targets), so
      // the stored text's spacing or key order never matters.
      const rows = await db.all(sql`
        UPDATE matches SET
          sets = ${JSON.stringify(result.sets)},
          note = ${result.note},
          version = version + 1,
          updated_by = ${result.updatedBy},
          updated_at = ${now}
        WHERE id = ${result.id}
          AND tournament_id = ${editableTournament(result.tournamentSlug, result.finishedStamp)}
          AND ${guard(result)}
          AND side_a_pair_id IS NOT NULL AND side_b_pair_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM tournaments AS st
            WHERE st.id = matches.tournament_id
              AND json_extract(st.scoring, '$.bestOf') = ${result.scoring.bestOf}
              AND json(json_extract(st.scoring, '$.targets')) = json(${JSON.stringify(result.scoring.targets)}))
        RETURNING id`);
      return rows.length ? "saved" : "not-editable";
    },
    async clearResult(match) {
      const rows = await db.all(sql`
        UPDATE matches SET
          sets = NULL,
          version = version + 1,
          updated_by = ${match.updatedBy},
          updated_at = ${now}
        WHERE id = ${match.id}
          AND tournament_id = ${editableTournament(match.tournamentSlug)}
          AND ${guard(match)}
        RETURNING id`);
      return rows.length ? "cleared" : "not-editable";
    },
    async finishedState(tournamentSlug) {
      // One batch, so the stamp and the rows are one snapshot.
      const [found, pairRows, matchRows] = await batchRows<
        [
          { stamp: string },
          { id: number; categoryId: string; zone: string | null },
          {
            id: number;
            categoryId: string;
            stageId: string;
            zone: string | null;
            sideA: number | null;
            sideB: number | null;
            sets: string | null;
          },
        ]
      >(
        database,
        sql`SELECT ${finishedStamp(sql`t.id`)} AS stamp FROM tournaments AS t
          WHERE t.slug = ${tournamentSlug} AND t.status = 'finished'`,
        sql`SELECT p.id AS id, p.category_id AS categoryId, p.zone AS zone
          FROM pairs AS p
          JOIN tournaments AS t ON t.id = p.tournament_id
          WHERE t.slug = ${tournamentSlug} AND t.status = 'finished'
          ORDER BY p.id`,
        sql`SELECT m.id AS id, m.category_id AS categoryId,
            m.stage_id AS stageId, m.zone AS zone,
            m.side_a_pair_id AS sideA, m.side_b_pair_id AS sideB,
            m.sets AS sets
          FROM matches AS m JOIN tournaments AS t ON t.id = m.tournament_id
          WHERE t.slug = ${tournamentSlug} AND t.status = 'finished'
          ORDER BY m.id`
      );
      if (!found.length) return undefined;
      const unreadable: number[] = [];
      const state = {
        stamp: String(found[0].stamp),
        pairs: pairRows.map(row => ({
          id: row.id,
          categoryId: row.categoryId,
          zone: row.zone,
        })),
        matches: matchRows.map(row => {
          const sets = setsOf(row.id, row.sets, unreadable);
          return {
            id: row.id,
            categoryId: row.categoryId,
            stageId: row.stageId,
            zone: row.zone,
            sideA: row.sideA,
            sideB: row.sideB,
            sets,
            // Stored, but not as `[a, b]` numbers: named, not "no result".
            ...(sets === null &&
              row.sets !== null && { unreadable: true as const }),
          };
        }),
      };
      logUnreadable(unreadable);
      return state;
    },
    async counts(tournamentSlug) {
      const [row] = await db.all<{ total: number; withoutResult: number }>(sql`
        SELECT count(*) AS total,
          coalesce(sum(CASE WHEN m.sets IS NULL THEN 1 ELSE 0 END), 0) AS withoutResult
        FROM matches AS m
        JOIN tournaments AS t ON t.id = m.tournament_id
        WHERE t.slug = ${tournamentSlug}`);
      return {
        total: Number(row?.total ?? 0),
        withoutResult: Number(row?.withoutResult ?? 0),
      };
    },
    async stages() {
      return db
        .select({
          id: stages.id,
          name: stages.name,
          sortOrder: stages.sortOrder,
        })
        .from(stages)
        .orderBy(asc(stages.sortOrder));
    },
    async pairOptions(tournamentSlug) {
      const rows = await db.all<{
        id: number;
        categoryId: string;
        name: string;
        zone: string | null;
      }>(sql`
        SELECT p.id AS id, p.category_id AS categoryId,
          p1.name || ' / ' || p2.name AS name, p.zone AS zone
        FROM pairs AS p
        JOIN tournaments AS t ON t.id = p.tournament_id
        JOIN players AS p1 ON p1.id = p.player_1_id
        JOIN players AS p2 ON p2.id = p.player_2_id
        WHERE t.slug = ${tournamentSlug}`);
      return rows.sort((a, b) => a.name.localeCompare(b.name, "es"));
    },
    async create(match) {
      // The number is the tournament's highest plus one, computed in the
      // INSERT itself (no read before), so two creates cannot both take
      // it: SQLite runs one write at a time. Should the unique index still
      // trip, the statement runs once more with a fresh number.
      const insert = () =>
        write<{ id: number }>(sql`
          INSERT INTO matches (tournament_id, category_id, stage_id, number,
            zone, scheduled_at, note, side_a_pair_id, side_b_pair_id, version,
            updated_by, updated_at)
          SELECT t.id, ${match.categoryId}, ${match.stageId},
            (SELECT coalesce(max(number), 0) + 1 FROM matches
              WHERE tournament_id = t.id),
            ${match.zone}, ${match.scheduledAt}, ${match.note}, ${match.sideA},
            ${match.sideB}, 1, ${match.updatedBy}, ${now}
          FROM ${editableTournament(match.tournamentSlug)} AS t
          WHERE ${timeFree(sql`t.id`, match.scheduledAt)}
          RETURNING id`);
      let rows = await insert();
      if (rows === "conflict") rows = await insert();
      if (rows === "conflict") return "conflict";
      return rows.length
        ? { created: rows[0].id }
        : refusedFor(match.tournamentSlug, match.scheduledAt);
    },
    async update(match) {
      const rows = await write(sql`
        UPDATE matches SET
          category_id = ${match.categoryId},
          stage_id = ${match.stageId},
          zone = ${match.zone},
          scheduled_at = ${match.scheduledAt},
          note = ${match.note},
          side_a_pair_id = ${match.sideA},
          side_b_pair_id = ${match.sideB},
          ${match.sets === undefined ? sql`` : sql`sets = ${JSON.stringify(match.sets)},`}
          version = version + 1,
          updated_by = ${match.updatedBy},
          updated_at = ${now}
        WHERE id = ${match.id}
          AND tournament_id = ${editableTournament(match.tournamentSlug, match.finishedStamp)}
          AND ${guard(match)}
          AND (scheduled_at IS ${match.scheduledAt}
            OR ${timeFree(sql`matches.tournament_id`, match.scheduledAt, sql`matches.id`)})
        RETURNING id`);
      if (rows === "conflict") return "conflict";
      // As the past-day rule, only a new time is checked (the `IS` above),
      // so a clash stored before the rule does not block other edits.
      return rows.length
        ? "updated"
        : refusedFor(match.tournamentSlug, match.scheduledAt, match);
    },
    async delete(match) {
      const rows = await db.all(sql`
        DELETE FROM matches
        WHERE id = ${match.id}
          AND tournament_id = ${editableTournament(match.tournamentSlug, match.finishedStamp)}
          AND ${guard(match)}
          AND sets IS NULL
        RETURNING id`);
      return rows.length ? "deleted" : "not-deletable";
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

/** A tournament row of the public reads, of a federation tournament or an evento. */
type PublishedTournamentRow = {
  id: number;
  slug: string;
  name: string;
  clubId: string;
  clubName: string;
  clubLogo: string;
  status: string;
  delayMinutes: number | null;
  notice: string | null;
  noticeUpdatedAt: string | null;
};

/** A pair row of the public reads, with its category name and players. */
type PublishedPairRow = {
  id: number;
  tournamentId: number;
  categoria: string;
  zona: string | null;
  slug1: string;
  name1: string;
  slug2: string;
  name2: string;
};

/** A match row of the public reads, with its category name. */
type PublishedMatchRow = {
  tournamentId: number;
  number: number;
  categoria: string;
  stageId: string;
  zona: string | null;
  scheduledAt: string | null;
  nota: string | null;
  sets: string | null;
  sideA: number | null;
  sideB: number | null;
};

/** Newest first by first match date (`tournamentDate`), then by slug. */
const newestFirst = (
  a: { slug: string },
  b: { slug: string },
  dateA: string | undefined,
  dateB: string | undefined
) => (dateB ?? "").localeCompare(dateA ?? "") || a.slug.localeCompare(b.slug);

/**
 * The tournaments of the public reads in the archive document shape, from
 * the rows of their three queries; shared by federation tournaments and
 * eventos, which read the same columns from their own tables. When
 * `scoringOf` gives a rule for a match's tournament and category, its stored
 * result is read under that rule (an evento's category scoring, issue 34):
 * one that breaks it is shown as an invalid result, as a mistyped Sheets
 * result was. `null` means the category's scoring cannot be read: its
 * results fail closed, each shown as invalid and counted by no standing.
 * Federation reads pass no rule: their results were validated on write
 * under the tournament's scoring.
 */
function toArchiveRecords(
  tournamentRows: readonly PublishedTournamentRow[],
  pairRows: readonly PublishedPairRow[],
  matchRows: readonly PublishedMatchRow[],
  scoringOf?: (
    tournamentId: number,
    categoria: string
  ) => ScoringRule | null | undefined
): ArchiveRecord[] {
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
    // Scores are numbers; a score stored as text ("6") is read as its
    // number, as the SQL aggregation casts it, so both count it alike.
    const stored =
      row.sets === null
        ? []
        : (JSON.parse(row.sets) as [unknown, unknown][]).map(
            ([a, b]): SetScore => [Number(a), Number(b)]
          );
    const rule = scoringOf?.(row.tournamentId, row.categoria);
    const result =
      rule === null
        ? resultUnderUnreadableScoring(stored)
        : rule
          ? resultUnderScoring(stored, rule)
          : { sets: stored };
    const partido: PartidoResuelto = {
      id: String(row.number),
      categoria: row.categoria,
      fase: faseOfStageId(row.stageId),
      ...(row.zona !== null && { zona: row.zona }),
      ...(fecha !== undefined && { fecha }),
      ...(hora !== undefined && { hora }),
      ...(row.nota !== null && { nota: row.nota }),
      sets: result.sets,
      ...(result.resultadoInvalido && {
        resultadoInvalido: result.resultadoInvalido,
      }),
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
      ...(row.status === "in_progress" && {
        inProgress: true,
        liveStatus: {
          delayMinutes: row.delayMinutes,
          notice: row.notice,
          noticeUpdatedAt: row.noticeUpdatedAt,
        },
      }),
    };
  });
}

/**
 * A public tournament's summary and the date its list sorts by, from a
 * summary row (no pair or match, only the first match's `scheduled_at`).
 */
function toSummaryEntry(row: {
  slug: string;
  name: string;
  clubId: string;
  clubName: string;
  clubLogo: string;
  status: string;
  firstMatch: string | null;
}) {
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
    inProgress: row.status === "in_progress",
  };
  return { summary, date: tournamentDate({ partidos }) };
}

/** Summaries in list order: in progress first, then newest first. */
const inListOrder = (
  entries: readonly ReturnType<typeof toSummaryEntry>[]
): TournamentSummary[] =>
  [...entries]
    .sort(
      (a, b) =>
        Number(b.summary.inProgress) - Number(a.summary.inProgress) ||
        newestFirst(a.summary, b.summary, a.date, b.date)
    )
    .map(({ summary }) => summary);

/**
 * Public tournaments backed by the D1 `tournaments`, `pairs` and `matches`
 * tables, in the archive document shape the domain uses, newest first by
 * `tournamentDate`. `list()` and `playerSlugs()` (stats, profiles, annual
 * tables) read only finished tournaments; the pages' reads (`summaries`,
 * `summary`, `get`) also the one in progress (issue 25), never a draft.
 * `list()` and `get(slug)` run three queries in one batch,
 * whatever the number of tournaments; `get` reads only the requested
 * tournament's pairs and matches. `summaries()` runs one query and reads no
 * pair. `inProgress()` (the header's live dot, issue 28) reads one row
 * through the `tournaments_single_in_progress` partial index.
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
  PublishedTournamentRepository &
  PublicTournamentRepository &
  LiveTournamentRepository {
  const db = drizzle(database);
  const player1 = alias(players, "player_1");
  const player2 = alias(players, "player_2");
  const finished = eq(tournaments.status, "finished");
  const published = inArray(tournaments.status, ["finished", "in_progress"]);
  // Columns that share a name across joined tables (`name`, `slug`) get an
  // alias: D1 returns rows keyed by column name, so the last one would win.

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
          status: tournaments.status,
          delayMinutes: tournaments.delayMinutes,
          notice: tournaments.notice,
          noticeUpdatedAt: tournaments.noticeUpdatedAt,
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

    return toArchiveRecords(tournamentRows, pairRows, matchRows);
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
        status: tournaments.status,
        firstMatch: sql<string | null>`min(${matches.scheduledAt})`.as(
          "first_match"
        ),
      })
      .from(tournaments)
      .innerJoin(clubs, eq(clubs.id, tournaments.clubId))
      .leftJoin(matches, eq(matches.tournamentId, tournaments.id))
      .where(where)
      .groupBy(tournaments.id);
    return rows.map(toSummaryEntry);
  }

  return {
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
    async list() {
      return (await read(finished))
        .map(record => ({ record, date: tournamentDate(record) }))
        .sort((a, b) => newestFirst(a.record, b.record, a.date, b.date))
        .map(({ record }) => record);
    },
    async get(slug) {
      const [record] = await read(and(published, eq(tournaments.slug, slug))!);
      return record;
    },
    async summaries() {
      // The one in progress first, then the finished ones, newest first.
      return inListOrder(await readSummaries(published));
    },
    async summary(slug) {
      const [found] = await readSummaries(
        and(published, eq(tournaments.slug, slug))!
      );
      return found?.summary;
    },
    async inProgress() {
      // The partial unique index answers this without scanning the table.
      const [found] = await db
        .select({ slug: tournaments.slug, nombre: tournaments.name })
        .from(tournaments)
        .where(eq(tournaments.status, "in_progress"))
        .limit(1);
      return found;
    },
  };
}

/**
 * Public eventos (unofficial tournaments) backed by the D1
 * `unofficial_tournaments`, `unofficial_categories`, `unofficial_pairs` and
 * `unofficial_matches` tables (issue 34), in the same document shape as the
 * federation tournaments (`toArchiveRecords`), never a draft. Separate from
 * the federation repository, so an evento never reaches `/torneos`, stats,
 * profiles, annual tables or the live dot.
 *
 * `get(slug)` runs four queries in one batch, whatever the number of
 * categories, pairs or matches, and reads only that evento's rows through
 * the slug and `tournament_id` indexes. Each match's result is read under its
 * own category's scoring. `summaries()` and `summary(slug)` run one query.
 */
export function createD1EventoRepository(
  database: D1Database
): PublishedEventoRepository {
  const db = drizzle(database);
  const player1 = alias(players, "player_1");
  const player2 = alias(players, "player_2");
  const published = inArray(unofficialTournaments.status, [
    "finished",
    "in_progress",
  ]);

  async function readSummaries(where: SQL) {
    const rows = await db
      .select({
        slug: unofficialTournaments.slug,
        name: unofficialTournaments.name,
        clubId: unofficialTournaments.clubId,
        clubName: sql<string>`${clubs.name}`.as("club_name"),
        clubLogo: clubs.logoPath,
        status: unofficialTournaments.status,
        firstMatch: sql<
          string | null
        >`min(${unofficialMatches.scheduledAt})`.as("first_match"),
      })
      .from(unofficialTournaments)
      .innerJoin(clubs, eq(clubs.id, unofficialTournaments.clubId))
      .leftJoin(
        unofficialMatches,
        eq(unofficialMatches.tournamentId, unofficialTournaments.id)
      )
      .where(where)
      .groupBy(unofficialTournaments.id);
    return rows.map(toSummaryEntry);
  }

  return {
    async get(slug) {
      const where = and(published, eq(unofficialTournaments.slug, slug))!;
      const [tournamentRows, categoryRows, pairRows, matchRows] =
        await db.batch([
          db
            .select({
              id: unofficialTournaments.id,
              slug: unofficialTournaments.slug,
              name: unofficialTournaments.name,
              clubId: unofficialTournaments.clubId,
              clubName: sql<string>`${clubs.name}`.as("club_name"),
              clubLogo: clubs.logoPath,
              status: unofficialTournaments.status,
              delayMinutes: unofficialTournaments.delayMinutes,
              notice: unofficialTournaments.notice,
              noticeUpdatedAt: unofficialTournaments.noticeUpdatedAt,
            })
            .from(unofficialTournaments)
            .innerJoin(clubs, eq(clubs.id, unofficialTournaments.clubId))
            .where(where),
          db
            .select({
              name: unofficialCategories.name,
              scoring: unofficialCategories.scoring,
            })
            .from(unofficialCategories)
            .innerJoin(
              unofficialTournaments,
              eq(unofficialTournaments.id, unofficialCategories.tournamentId)
            )
            .where(where)
            .orderBy(
              asc(unofficialCategories.sortOrder),
              asc(unofficialCategories.id)
            ),
          db
            .select({
              id: unofficialPairs.id,
              tournamentId: unofficialPairs.tournamentId,
              categoria: unofficialCategories.name,
              zona: unofficialPairs.zone,
              slug1: sql<string>`${player1.slug}`.as("slug_1"),
              name1: sql<string>`${player1.name}`.as("name_1"),
              slug2: sql<string>`${player2.slug}`.as("slug_2"),
              name2: sql<string>`${player2.name}`.as("name_2"),
            })
            .from(unofficialPairs)
            .innerJoin(
              unofficialTournaments,
              eq(unofficialTournaments.id, unofficialPairs.tournamentId)
            )
            .innerJoin(
              unofficialCategories,
              eq(unofficialCategories.id, unofficialPairs.categoryId)
            )
            .innerJoin(player1, eq(player1.id, unofficialPairs.player1Id))
            .innerJoin(player2, eq(player2.id, unofficialPairs.player2Id))
            .where(where)
            .orderBy(asc(unofficialPairs.id)),
          db
            .select({
              tournamentId: unofficialMatches.tournamentId,
              number: unofficialMatches.number,
              categoria: unofficialCategories.name,
              stageId: unofficialMatches.stageId,
              zona: unofficialMatches.zone,
              scheduledAt: unofficialMatches.scheduledAt,
              nota: unofficialMatches.note,
              sets: unofficialMatches.sets,
              sideA: unofficialMatches.sideAPairId,
              sideB: unofficialMatches.sideBPairId,
            })
            .from(unofficialMatches)
            .innerJoin(
              unofficialTournaments,
              eq(unofficialTournaments.id, unofficialMatches.tournamentId)
            )
            .innerJoin(
              unofficialCategories,
              eq(unofficialCategories.id, unofficialMatches.categoryId)
            )
            .where(where)
            .orderBy(asc(unofficialMatches.number)),
        ]);

      const categorias: EventoCategory[] = categoryRows.map(row => {
        const scoring = parseStoredScoring(row.scoring);
        return {
          nombre: row.name,
          ...(scoring && { puntuacion: scoringRuleOf(scoring) }),
        };
      });
      const ruleOf = new Map(
        categorias.map(categoria => [categoria.nombre, categoria.puntuacion])
      );
      const [record] = toArchiveRecords(
        tournamentRows,
        pairRows,
        matchRows,
        // A category whose scoring cannot be read fails closed.
        (_, categoria) => ruleOf.get(categoria) ?? null
      );
      return record && { ...record, categorias };
    },
    async summaries() {
      return inListOrder(await readSummaries(published));
    },
    async summary(slug) {
      const [found] = await readSummaries(
        and(published, eq(unofficialTournaments.slug, slug))!
      );
      return found?.summary;
    },
  };
}

/**
 * The SQLite-specific SQL functions of the public reads, isolated here. A
 * Postgres adapter replaces these three, and also `batchRows` (see there)
 * and the date handling in `toOutlines` (pg returns `Date` for timestamp
 * columns, not ISO text to slice). `matches.sets` is a
 * JSON text array of [a, b] set scores, and `scheduled_at` ISO text
 * ("YYYY-MM-DDTHH:MM"). With Postgres types (jsonb, timestamp):
 * - setsWonByA: (SELECT count(*) FROM jsonb_array_elements(sets) s
 *   WHERE CAST(s->>0 AS INTEGER) > CAST(s->>1 AS INTEGER))
 * - setsPlayed: coalesce(jsonb_array_length(sets), 0)
 * - yearOf: CAST(EXTRACT(YEAR FROM x) AS INTEGER)
 * Date comparisons (`since <= scheduled_at`) are plain comparisons: ISO text
 * orders as dates do, and date/timestamp columns compare natively.
 */
const SQLITE = {
  /**
   * Sets side a won: a set goes to side a only when it scored more. Scores
   * are cast: SQLite ranks any text above any integer, so a score stored as
   * text ("6") would otherwise beat 10.
   */
  setsWonByA: (sets: string) =>
    `(SELECT count(*) FROM json_each(${sets}) WHERE CAST(json_extract(json_each.value, '$[0]') AS INTEGER) > CAST(json_extract(json_each.value, '$[1]') AS INTEGER))`,
  /** Sets played; none for an unscored match. */
  setsPlayed: (sets: string) => `coalesce(json_array_length(${sets}), 0)`,
  /** The year of an ISO date or date-time, as an integer. */
  yearOf: (iso: string) => `CAST(substr(${iso}, 1, 4) AS INTEGER)`,
};

/**
 * `categoryOn` in SQL: the category id in effect for `player` on `date`
 * (the latest entry on or before it, else the first), NULL without a date.
 */
const categoryOnSql = (
  player: string,
  date: string
) => `CASE WHEN ${date} IS NULL THEN NULL ELSE coalesce(
  (SELECT pc.category_id FROM player_categories pc
    WHERE pc.player_id = ${player} AND pc.since <= ${date} ORDER BY pc.since DESC LIMIT 1),
  (SELECT pc.category_id FROM player_categories pc
    WHERE pc.player_id = ${player} ORDER BY pc.since LIMIT 1)) END`;

/** `positionIn` in SQL: the position in effect for `player` in `year`. */
const positionInSql = (player: string, year: string) => `coalesce(
  (SELECT pp.position FROM player_positions pp
    WHERE pp.player_id = ${player} AND pp.year <= ${year} ORDER BY pp.year DESC LIMIT 1),
  (SELECT pp.position FROM player_positions pp
    WHERE pp.player_id = ${player} ORDER BY pp.year LIMIT 1))`;

/** Finished tournaments with their first match's `scheduled_at`. */
const DATED_TOURNAMENTS = `SELECT t.id AS id, t.slug AS slug, t.name AS name,
    (SELECT min(m.scheduled_at) FROM matches m WHERE m.tournament_id = t.id) AS first_match
  FROM tournaments t WHERE t.status = 'finished'`;

/**
 * The annual table rows of one category over a set of tournaments, one row
 * per player and position, counted as `annualTableEntries` counts them:
 * - a match has a winner when both sides are pairs and one side won more
 *   sets (`matchResult`);
 * - a pair reached the final when it played a `final` match, scored or not,
 *   and won the title when it won it;
 * - every pair of the category gives its two players a row, even without a
 *   match;
 * - a tournament counts for a player on its first match date, only in the
 *   official category held that day and under the position of that year;
 *   undated tournaments count nowhere;
 * - `categoria_final` is the official category on the last match date of
 *   the set (the promoted mark).
 * `cat` (id, name) and `period` (id, first_match) are CTEs the caller gives.
 */
function annualEntriesQuery(cat: SQL, period: SQL): SQL {
  return sql`WITH
cat AS (${cat}),
period AS MATERIALIZED (${period}),
period_end AS (
  SELECT max(m.scheduled_at) AS at FROM matches m
  WHERE m.tournament_id IN (SELECT id FROM period)
),
results AS (
  SELECT m.side_a_pair_id AS a, m.side_b_pair_id AS b,
    CASE WHEN m.stage_id = 'final' THEN 1 ELSE 0 END AS is_final,
    ${sql.raw(SQLITE.setsWonByA("m.sets"))} AS sets_a,
    ${sql.raw(SQLITE.setsPlayed("m.sets"))} AS sets_played
  FROM matches m
  WHERE m.tournament_id IN (SELECT id FROM period)
    AND m.category_id = (SELECT id FROM cat)
    AND m.side_a_pair_id IS NOT NULL AND m.side_b_pair_id IS NOT NULL
),
sides AS (
  SELECT a AS pair_id, is_final,
    CASE WHEN 2 * sets_a = sets_played THEN NULL
      WHEN 2 * sets_a > sets_played THEN 1 ELSE 0 END AS won
  FROM results
  UNION ALL
  SELECT b, is_final,
    CASE WHEN 2 * sets_a = sets_played THEN NULL
      WHEN 2 * sets_a < sets_played THEN 1 ELSE 0 END
  FROM results
),
pair_figures AS (
  SELECT p.id AS id, p.tournament_id AS tournament_id,
    p.player_1_id AS player_1_id, p.player_2_id AS player_2_id,
    coalesce(max(s.is_final), 0) AS finales,
    coalesce(sum(CASE WHEN s.won = 1 AND s.is_final = 1 THEN 1 ELSE 0 END), 0) AS titulos,
    coalesce(sum(CASE WHEN s.won = 1 THEN 1 ELSE 0 END), 0) AS ganados,
    coalesce(sum(CASE WHEN s.won = 0 THEN 1 ELSE 0 END), 0) AS perdidos
  FROM pairs p LEFT JOIN sides s ON s.pair_id = p.id
  WHERE p.tournament_id IN (SELECT id FROM period)
    AND p.category_id = (SELECT id FROM cat)
  GROUP BY p.id, p.tournament_id, p.player_1_id, p.player_2_id
),
player_figures AS (
  SELECT player_1_id AS player_id, tournament_id, finales, titulos, ganados, perdidos
  FROM pair_figures
  UNION ALL
  SELECT player_2_id, tournament_id, finales, titulos, ganados, perdidos
  FROM pair_figures
),
counted AS (
  SELECT f.player_id AS player_id, f.finales AS finales, f.titulos AS titulos,
    f.ganados AS ganados, f.perdidos AS perdidos,
    ${sql.raw(categoryOnSql("f.player_id", "period.first_match"))} AS official,
    ${sql.raw(positionInSql("f.player_id", SQLITE.yearOf("period.first_match")))} AS posicion
  FROM player_figures f INNER JOIN period ON period.id = f.tournament_id
  WHERE period.first_match IS NOT NULL
)
SELECT pl.slug AS jugador, pl.name AS nombre, c.posicion AS posicion,
  sum(c.titulos) AS titulos, sum(c.finales) AS finales,
  sum(c.ganados) AS ganados, sum(c.perdidos) AS perdidos,
  (SELECT k.name FROM categories k
    WHERE k.id = ${sql.raw(categoryOnSql("pl.id", "(SELECT at FROM period_end)"))}) AS categoria_final,
  (SELECT name FROM cat) AS categoria
FROM counted c INNER JOIN players pl ON pl.id = c.player_id
WHERE c.posicion IS NOT NULL AND c.official = (SELECT id FROM cat)
GROUP BY pl.id, pl.slug, pl.name, c.posicion
ORDER BY pl.slug, c.posicion`;
}

type EntryRow = {
  jugador: string;
  nombre: string;
  posicion: Posicion;
  titulos: number;
  finales: number;
  ganados: number;
  perdidos: number;
  categoria_final: string | null;
  categoria: string;
};

const toEntry = (row: EntryRow): AnnualTableEntry => ({
  player: { id: row.jugador, nombreOficial: row.nombre },
  categoria: row.categoria,
  posicion: row.posicion,
  figures: {
    titulos: Number(row.titulos),
    finales: Number(row.finales),
    partidosGanados: Number(row.ganados),
    partidosPerdidos: Number(row.perdidos),
  },
  categoriaFinal: row.categoria_final ?? undefined,
});

type OutlineRow = { slug: string; name: string; first_match: string | null };

/** Outlines without pairs, newest first by first match date, then slug. */
const toOutlines = (rows: readonly OutlineRow[]): TournamentOutline[] =>
  rows
    .map(row => ({ row, fecha: row.first_match?.slice(0, 10) }))
    .sort(
      (a, b) =>
        (b.fecha ?? "").localeCompare(a.fecha ?? "") ||
        a.row.slug.localeCompare(b.row.slug)
    )
    .map(({ row, fecha }) => ({
      slug: row.slug,
      nombre: row.name,
      edition: editionOf(row.name),
      partidos: fecha ? [{ fecha }] : [],
    }));

const CATEGORIES = sql`SELECT id, name, sort_order AS "sortOrder" FROM categories ORDER BY sort_order`;

const dialect = new SQLiteSyncDialect();

/** The most parameters D1 binds to one statement. */
export const D1_MAX_BOUND_PARAMETERS = 100;

/**
 * Fails loudly before D1 would reject a statement for binding too many
 * parameters (`annualFigures` binds one per tournament slug, plus the
 * category), so the cause is named instead of a generic D1 error.
 */
export function assertBindable(count: number): void {
  if (count > D1_MAX_BOUND_PARAMETERS)
    throw new Error(
      `A D1 statement can bind at most ${D1_MAX_BOUND_PARAMETERS} parameters; this one has ${count}.`
    );
}

/**
 * Runs `queries` in one D1 round trip (`D1Database.batch`) and returns each
 * one's rows as objects. Drizzle's own `db.batch` cannot bind parameters of
 * raw `sql` queries (0.45), so they are compiled here. D1-specific: a
 * Postgres adapter runs the same queries in one REPEATABLE READ
 * transaction, so they read one snapshot as a D1 batch does. The
 * statistics guess relies on that: its figures and the outlines the page
 * checks them against must come from the same data.
 */
async function batchRows<T extends unknown[]>(
  database: D1Database,
  ...queries: { [K in keyof T]: SQL }
): Promise<{ [K in keyof T]: T[K][] }> {
  const results = await database.batch(
    queries.map(query => {
      const { sql: text, params } = dialect.sqlToQuery(query);
      assertBindable(params.length);
      return database.prepare(text).bind(...params);
    })
  );
  return results.map(result => result.results) as { [K in keyof T]: T[K][] };
}

/**
 * The public page reads over D1, in portable SQL (CTEs, GROUP BY, CASE,
 * COALESCE, joins) except the helpers in `SQLITE`. Each page's reads run as
 * one batch (`batchRows`): one round trip. Tested against `createInMemoryPublicReads`.
 */
export function createD1PublicReads(database: D1Database): PublicPageReads {
  return {
    async statistics({ categoria, periodo }) {
      // The request's category: the URL slug matched against the category id
      // (ids are slugs), or the first by sort order.
      const cat =
        categoria === undefined
          ? sql`SELECT id, name FROM categories WHERE sort_order = (SELECT min(sort_order) FROM categories)`
          : sql`SELECT id, name FROM categories WHERE id = ${categoria}`;
      // The request's period, guessed from the path as `buildPeriodViews`
      // names it: "" is the latest year, "<year>" a year and
      // "<year>/<season>" a season (its name in the tournament name). The
      // page checks the guess against the views it builds.
      const [anio, temporada, ...extra] = periodo.split("/");
      const year = SQLITE.yearOf("d.first_match");
      const dated = sql.raw(DATED_TOURNAMENTS);
      const period =
        periodo === ""
          ? sql`SELECT d.id, d.slug, d.first_match FROM (${dated}) d
              WHERE d.first_match IS NOT NULL AND ${sql.raw(year)} = (
                SELECT max(${sql.raw(SQLITE.yearOf("x.first_match"))}) FROM (${dated}) x)`
          : /^\d{4}$/.test(anio) && extra.length === 0
            ? sql`SELECT d.id, d.slug, d.first_match FROM (${dated}) d
                WHERE d.first_match IS NOT NULL AND ${sql.raw(year)} = ${Number(anio)}
                ${temporada === undefined ? sql`` : sql`AND lower(d.name) LIKE ${`%${temporada}%`}`}`
            : sql`SELECT d.id, d.slug, d.first_match FROM (${dated}) d WHERE 1 = 0`;

      const [outlineRows, categoryRows, guessRows, entryRows] = await batchRows<
        [
          OutlineRow,
          Category,
          { categoria: string; slug: string | null },
          EntryRow,
        ]
      >(
        database,
        sql.raw(DATED_TOURNAMENTS),
        CATEGORIES,
        sql`WITH cat AS (${cat}), period AS (${period})
          SELECT cat.name AS categoria, period.slug AS slug
          FROM cat LEFT JOIN period ON 1 = 1`,
        annualEntriesQuery(cat, period)
      );
      return {
        outlines: toOutlines(outlineRows),
        categories: categoryRows,
        guess: {
          categoria: guessRows[0]?.categoria,
          slugs: guessRows.flatMap(row =>
            row.slug === null ? [] : [row.slug]
          ),
          filas: entryRows.map(toEntry),
        },
      };
    },

    async annualFigures(slugs, categoria) {
      if (slugs.length === 0) return [];
      const list = sql.join(
        slugs.map(slug => sql`${slug}`),
        sql`, `
      );
      const [rows] = await batchRows<[EntryRow]>(
        database,
        annualEntriesQuery(
          sql`SELECT id, name FROM categories WHERE name = ${categoria}`,
          sql`SELECT d.id, d.slug, d.first_match FROM (${sql.raw(DATED_TOURNAMENTS)}) d
            WHERE d.slug IN (${list})`
        )
      );
      return rows.map(toEntry);
    },

    async profile(playerSlug) {
      const me = sql`(SELECT id FROM players WHERE slug = ${playerSlug})`;
      const [
        playerRows,
        categoryRows,
        positionRows,
        playedRows,
        categoryList,
        recordRows,
      ] = await batchRows<
        [
          { slug: string; name: string },
          { desde: string; categoria: string },
          { anio: number; posicion: Posicion },
          OutlineRow,
          Category,
          PairRecordRow,
        ]
      >(
        database,
        sql`SELECT slug, name FROM players WHERE slug = ${playerSlug}`,
        sql`SELECT pc.since AS desde, k.name AS categoria
            FROM player_categories pc INNER JOIN categories k ON k.id = pc.category_id
            WHERE pc.player_id = ${me} ORDER BY pc.since`,
        sql`SELECT pp.year AS anio, pp.position AS posicion
            FROM player_positions pp WHERE pp.player_id = ${me} ORDER BY pp.year`,
        sql`SELECT t.slug, t.name,
              (SELECT min(m.scheduled_at) FROM matches m WHERE m.tournament_id = t.id) AS first_match
            FROM tournaments t
            WHERE t.status = 'finished' AND t.id IN (
              SELECT p.tournament_id FROM pairs p WHERE p.player_1_id = ${me}
              UNION
              SELECT p.tournament_id FROM pairs p WHERE p.player_2_id = ${me})`,
        CATEGORIES,
        pairRecordsQuery(me)
      );
      const [row] = playerRows;
      return {
        player: row && {
          id: row.slug,
          nombreOficial: row.name,
          ...(categoryRows.length && {
            categorias: categoryRows.map(({ desde, categoria }) => ({
              desde,
              categoria,
            })),
          }),
          ...(positionRows.length && {
            posiciones: positionRows.map(({ anio, posicion }) => ({
              anio: Number(anio),
              posicion,
            })),
          }),
        },
        played: toOutlines(playedRows),
        categories: categoryList,
        records: recordRows.map(toPairRecord),
      };
    },

    async sitemap() {
      // Plain reads joined here rather than in SQL: each table is read once
      // (pairs by far the largest), instead of once per player or per side.
      const [playerRows, categorized, outlineRows, pairRows, categoryRows] =
        await batchRows<
          [
            { id: number; slug: string; name: string },
            { player_id: number },
            OutlineRow & { id: number },
            { tournament_id: number; player_1_id: number; player_2_id: number },
            Category,
          ]
        >(
          database,
          sql`SELECT id, slug, name FROM players`,
          sql`SELECT DISTINCT player_id FROM player_categories`,
          sql.raw(DATED_TOURNAMENTS),
          sql`SELECT tournament_id, player_1_id, player_2_id FROM pairs`,
          CATEGORIES
        );
      const slugOf = new Map(playerRows.map(row => [row.id, row.slug]));
      const finished = new Map(outlineRows.map(row => [row.id, row.slug]));
      const played = new Map<string, [string, string]>();
      for (const pair of pairRows) {
        const torneo = finished.get(pair.tournament_id);
        if (torneo === undefined) continue;
        for (const id of [pair.player_1_id, pair.player_2_id]) {
          const jugador = slugOf.get(id)!;
          played.set(`${jugador}\n${torneo}`, [jugador, torneo]);
        }
      }
      const publicIds = new Set(categorized.map(row => row.player_id));
      for (const pair of pairRows)
        if (finished.has(pair.tournament_id)) {
          publicIds.add(pair.player_1_id);
          publicIds.add(pair.player_2_id);
        }
      return {
        players: playerRows
          .filter(row => publicIds.has(row.id))
          .map(row => ({ id: row.slug, nombreOficial: row.name }))
          .sort(byNombreOficial)
          .map(player => player.id),
        outlines: toOutlines(outlineRows),
        played: [...played.values()],
        categories: categoryRows,
      };
    },
  };
}

type PairRecordRow = {
  torneo: string;
  categoria: string;
  companero: string;
  partidos: number;
  titulos: number;
  subcampeonatos: number;
  ganados: number;
  perdidos: number;
  sets_ganados: number;
  sets_perdidos: number;
  final: number;
  semi: number;
};

const toPairRecord = (row: PairRecordRow): PairRecord => ({
  torneo: row.torneo,
  categoria: row.categoria,
  companero: row.companero,
  partidos: Number(row.partidos),
  titulos: Number(row.titulos),
  subcampeonatos: Number(row.subcampeonatos),
  partidosGanados: Number(row.ganados),
  partidosPerdidos: Number(row.perdidos),
  setsGanados: Number(row.sets_ganados),
  setsPerdidos: Number(row.sets_perdidos),
  final: Number(row.final) === 1,
  semi: Number(row.semi) === 1,
});

/**
 * Every pair of the player `me` (a subquery for their id) in a finished
 * tournament, with its figures, as `playerPairRecords` counts them: only
 * matches between two pairs; sets count even without a winner; a final or
 * semifinal is reached when played, scored or not.
 */
function pairRecordsQuery(me: SQL): SQL {
  return sql`WITH
own AS (
  SELECT p.id AS pair_id, t.slug AS torneo, k.name AS categoria,
    CASE WHEN p.player_1_id = ${me} THEN p.player_2_id ELSE p.player_1_id END AS partner_id
  FROM pairs p
    INNER JOIN tournaments t ON t.id = p.tournament_id
    INNER JOIN categories k ON k.id = p.category_id
  WHERE t.status = 'finished' AND (p.player_1_id = ${me} OR p.player_2_id = ${me})
),
played AS (
  SELECT own.pair_id AS pair_id, m.stage_id AS stage_id, 1 AS is_a,
    ${sql.raw(SQLITE.setsWonByA("m.sets"))} AS sets_a, ${sql.raw(SQLITE.setsPlayed("m.sets"))} AS sets_played
  FROM own INNER JOIN matches m ON m.side_a_pair_id = own.pair_id
  WHERE m.side_b_pair_id IS NOT NULL
  UNION ALL
  SELECT own.pair_id, m.stage_id, 0,
    ${sql.raw(SQLITE.setsWonByA("m.sets"))}, ${sql.raw(SQLITE.setsPlayed("m.sets"))}
  FROM own INNER JOIN matches m ON m.side_b_pair_id = own.pair_id
  WHERE m.side_a_pair_id IS NOT NULL
),
scored AS (
  SELECT pair_id, stage_id,
    CASE WHEN is_a = 1 THEN sets_a ELSE sets_played - sets_a END AS sets_won,
    CASE WHEN is_a = 1 THEN sets_played - sets_a ELSE sets_a END AS sets_lost
  FROM played
)
SELECT own.torneo AS torneo, own.categoria AS categoria, partner.slug AS companero,
  count(s.pair_id) AS partidos,
  coalesce(sum(CASE WHEN s.stage_id = 'final' AND s.sets_won > s.sets_lost THEN 1 ELSE 0 END), 0) AS titulos,
  coalesce(sum(CASE WHEN s.stage_id = 'final' AND s.sets_won < s.sets_lost THEN 1 ELSE 0 END), 0) AS subcampeonatos,
  coalesce(sum(CASE WHEN s.sets_won > s.sets_lost THEN 1 ELSE 0 END), 0) AS ganados,
  coalesce(sum(CASE WHEN s.sets_won < s.sets_lost THEN 1 ELSE 0 END), 0) AS perdidos,
  coalesce(sum(s.sets_won), 0) AS sets_ganados,
  coalesce(sum(s.sets_lost), 0) AS sets_perdidos,
  coalesce(max(CASE WHEN s.stage_id = 'final' THEN 1 ELSE 0 END), 0) AS final,
  coalesce(max(CASE WHEN s.stage_id = 'semifinal' THEN 1 ELSE 0 END), 0) AS semi
FROM own
  INNER JOIN players partner ON partner.id = own.partner_id
  LEFT JOIN scored s ON s.pair_id = own.pair_id
GROUP BY own.pair_id, own.torneo, own.categoria, partner.slug`;
}
