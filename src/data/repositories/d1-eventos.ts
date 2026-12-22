import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { alias } from "drizzle-orm/sqlite-core";

import {
  clubs,
  players,
  unofficialCategories,
  unofficialMatches,
  unofficialPairs,
  unofficialTournaments,
} from "../../db/schema.js";
import { isListedEvento } from "../../domain/evento-listing.js";
import type { TournamentStatus } from "../../domain/tournament-admin.js";
import {
  parseStoredScoring,
  scoringRuleOf,
  serializeScoring,
} from "../../domain/tournament-scoring.js";
import {
  createD1Lifecycle,
  createD1OperatorAssignments,
  inListOrder,
  isConstraintError,
  parseOperatorIds,
  toArchiveRecords,
  toSummaryEntry,
} from "./d1.js";
import {
  KIND_TABLES,
  runBatch,
  scoringChangeStatements,
} from "./tournament-tables.js";
import type {
  EventoAdminRepository,
  EventoCategory,
  EventoCategoryAdmin,
  EventoListEntry,
  PublishedEventoRepository,
} from "./types.js";

// The one evento repository module: the public reads (issue 34) and the
// admin's writes (issues 36 to 39), on the D1 `unofficial_*` tables.

// Eventos as the admin creates and edits them (issue 36), on the D1
// `unofficial_tournaments` and `unofficial_categories` tables. The table
// names come from `KIND_TABLES` (./tournament-tables.ts), and the scoring
// change is the federation's own batch, run on one category. Each write
// puts its rule in its `WHERE`: a status change between the page's check
// and the write cannot slip through.

const EVENTOS = KIND_TABLES.evento;

/** The columns of an evento in a list, joined to its club. */
const ENTRY = sql`e.slug AS slug, e.name AS name, e.club_id AS "clubId",
  c.name AS "clubName", e.status AS status, e.listed AS listed`;

/** A list row as D1 returns it: `listed` is the stored 0 or 1. */
type EntryRow = Omit<EventoListEntry, "listed"> & { listed: number };

const toListEntry = ({ listed, ...row }: EntryRow): EventoListEntry => ({
  ...row,
  listed: listed === 1,
});

/** The evento's id while it is a draft, else `NULL`. */
const draftId = (slug: string) =>
  sql`(SELECT id FROM ${EVENTOS.tournaments} WHERE slug = ${slug} AND status = 'draft')`;

type CategoryRow = {
  id: number;
  name: string;
  sortOrder: number;
  scoring: string;
  pairs: number;
  matches: number;
  results: number;
};

export function createD1EventoAdminRepository(
  database: D1Database
): EventoAdminRepository {
  const db = drizzle(database);

  /** Whether the evento is a draft: tells a duplicate from a refusal. */
  async function isDraft(slug: string): Promise<boolean> {
    const rows = await db.all(
      sql`SELECT 1 FROM ${EVENTOS.tournaments} WHERE slug = ${slug} AND status = 'draft'`
    );
    return rows.length > 0;
  }

  return {
    // The operators (issue 38): the federation's statements, on the
    // evento's table.
    ...createD1OperatorAssignments(database, "evento"),
    // The lifecycle and the delay and notice (issue 39): the federation's
    // statements, on the evento's table, with no one-in-progress rule.
    ...createD1Lifecycle(database, "evento"),
    async list() {
      const rows = await db.all<EntryRow>(sql`SELECT ${ENTRY}
        FROM ${EVENTOS.tournaments} AS e JOIN clubs AS c ON c.id = e.club_id
        ORDER BY e.id DESC`);
      return rows.map(toListEntry);
    },
    async slugs() {
      const rows = await db.all<{ slug: string }>(
        sql`SELECT slug FROM ${EVENTOS.tournaments}`
      );
      return rows.map(row => row.slug);
    },
    async get(slug) {
      const [eventos = [], categories = []] = await runBatch(database, [
        sql`SELECT ${ENTRY},
            e.delay_minutes AS "delayMinutes", e.notice AS notice,
            e.notice_updated_at AS "noticeUpdatedAt",
            (SELECT json_group_array(o.user_id) FROM ${EVENTOS.operators} AS o
              WHERE o.tournament_id = e.id) AS "operatorIds",
            EXISTS (SELECT 1 FROM ${EVENTOS.matches} AS m
              WHERE m.tournament_id = e.id AND m.sets IS NOT NULL) AS "hasResults"
          FROM ${EVENTOS.tournaments} AS e JOIN clubs AS c ON c.id = e.club_id
          WHERE e.slug = ${slug} LIMIT 1`,
        sql`SELECT k.id AS id, k.name AS name, k.sort_order AS "sortOrder",
            k.scoring AS scoring,
            (SELECT count(*) FROM ${EVENTOS.pairs} AS p
              WHERE p.category_id = k.id) AS pairs,
            (SELECT count(*) FROM ${EVENTOS.matches} AS m
              WHERE m.category_id = k.id) AS matches,
            (SELECT count(*) FROM ${EVENTOS.matches} AS m
              WHERE m.category_id = k.id AND m.sets IS NOT NULL) AS results
          FROM unofficial_categories AS k
          WHERE k.tournament_id = (SELECT id FROM ${EVENTOS.tournaments} WHERE slug = ${slug})
          ORDER BY k.sort_order, k.id`,
      ]);
      const evento = eventos[0] as
        | (EntryRow & {
            operatorIds: unknown;
            hasResults: number;
            delayMinutes: number | null;
            notice: string | null;
            noticeUpdatedAt: string | null;
          })
        | undefined;
      if (!evento) return undefined;
      return {
        slug: evento.slug,
        name: evento.name,
        clubId: evento.clubId,
        clubName: evento.clubName,
        status: evento.status as TournamentStatus,
        listed: evento.listed === 1,
        operatorIds: parseOperatorIds(evento.operatorIds),
        hasResults: Boolean(evento.hasResults),
        delayMinutes: evento.delayMinutes,
        notice: evento.notice,
        noticeUpdatedAt: evento.noticeUpdatedAt,
        categories: (categories as CategoryRow[]).map(
          (row): EventoCategoryAdmin => ({
            id: row.id,
            name: row.name,
            sortOrder: row.sortOrder,
            scoring: parseStoredScoring(row.scoring),
            pairs: row.pairs,
            matches: row.matches,
            results: row.results,
          })
        ),
      };
    },
    async create(evento) {
      // The unique slug decides, so two saves racing for it cannot both win.
      const rows = await db.all(sql`
        INSERT INTO ${EVENTOS.tournaments} (slug, name, club_id, status, listed)
        VALUES (${evento.slug}, ${evento.name}, ${evento.clubId}, 'draft',
          ${evento.listed ? 1 : 0})
        ON CONFLICT (slug) DO NOTHING
        RETURNING id`);
      return rows.length ? "created" : "duplicate";
    },
    async updateDetails(evento) {
      const rows = await db.all(sql`
        UPDATE ${EVENTOS.tournaments}
        SET name = ${evento.name}, club_id = ${evento.clubId},
          listed = ${evento.listed ? 1 : 0}
        WHERE slug = ${evento.slug} AND status <> 'finished'
        RETURNING id`);
      return rows.length ? "updated" : "not-editable";
    },
    async updateListing(evento) {
      // Any status: the listing changes no result (issue 44).
      const rows = await db.all(sql`
        UPDATE ${EVENTOS.tournaments} SET listed = ${evento.listed ? 1 : 0}
        WHERE slug = ${evento.slug}
        RETURNING id`);
      return rows.length ? "updated" : "not-found";
    },
    async addCategory(category) {
      // Last in the order. The unique (evento, name) index turns a name
      // saved meanwhile into nothing written.
      const rows = await db.all(sql`
        INSERT INTO unofficial_categories (tournament_id, name, scoring, sort_order)
        SELECT e.id, ${category.name}, ${serializeScoring(category.scoring)},
          coalesce((SELECT max(k.sort_order) FROM unofficial_categories AS k
            WHERE k.tournament_id = e.id), 0) + 1
        FROM ${EVENTOS.tournaments} AS e
        WHERE e.slug = ${category.slug} AND e.status = 'draft'
        ON CONFLICT (tournament_id, name) DO NOTHING
        RETURNING id`);
      if (rows.length) return "added";
      return (await isDraft(category.slug)) ? "duplicate" : "not-editable";
    },
    async renameCategory(category) {
      let rows: unknown[];
      try {
        rows = await db.all(sql`
          UPDATE unofficial_categories SET name = ${category.name}
          WHERE id = ${category.categoryId}
            AND tournament_id = ${draftId(category.slug)}
          RETURNING id`);
      } catch (error) {
        // The only constraint a rename can break: the unique name.
        if (isConstraintError(error)) return "duplicate";
        throw error;
      }
      return rows.length ? "renamed" : "not-editable";
    },
    async reorderCategories({ slug, expected, order }) {
      if (expected.length === 0 || order.length !== expected.length) {
        return "not-editable";
      }
      const position = sql.join(
        order.map((id, index) => sql`WHEN ${id} THEN ${index + 1}`),
        sql` `
      );
      const seen = sql.join(
        expected.map(row => sql`(${row.id}, ${row.sortOrder})`),
        sql`, `
      );
      const evento = draftId(slug);
      const rows = await db.all(sql`
        UPDATE unofficial_categories SET sort_order = CASE id ${position} END
        WHERE tournament_id = ${evento}
          AND (SELECT count(*) FROM unofficial_categories
            WHERE tournament_id = ${evento}) = ${expected.length}
          AND (SELECT count(*) FROM unofficial_categories
            WHERE tournament_id = ${evento}
              AND (id, sort_order) IN (VALUES ${seen})) = ${expected.length}
        RETURNING id`);
      return rows.length ? "reordered" : "not-editable";
    },
    async removeCategory({ slug, categoryId }) {
      const rows = await db.all(sql`
        DELETE FROM unofficial_categories
        WHERE id = ${categoryId} AND tournament_id = ${draftId(slug)}
          AND NOT EXISTS (SELECT 1 FROM ${EVENTOS.pairs} WHERE category_id = ${categoryId})
          AND NOT EXISTS (SELECT 1 FROM ${EVENTOS.matches} WHERE category_id = ${categoryId})
        RETURNING id`);
      return rows.length ? "removed" : "not-removable";
    },
    async updateCategoryScoring(category) {
      const [deleted = [], updated = []] = await runBatch(
        database,
        scoringChangeStatements(
          {
            kind: "evento",
            slug: category.slug,
            categoryId: category.categoryId,
          },
          category
        )
      );
      return updated.length ? { deleted: deleted.length } : "not-editable";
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
 * `summaries()` holds only the listed eventos (issue 44, `isListedEvento`);
 * `summary` and `get` answer for an unlisted one too, by its link.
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
        listed: unofficialTournaments.listed,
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
    return rows.map(row => ({
      ...toSummaryEntry(row),
      listing: { status: row.status, listed: row.listed === 1 },
    }));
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
              listed: unofficialTournaments.listed,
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
      return (
        record && {
          ...record,
          categorias,
          listed: tournamentRows[0]?.listed === 1,
        }
      );
    },
    async summaries() {
      const rows = await readSummaries(published);
      return inListOrder(rows.filter(row => isListedEvento(row.listing)));
    },
    async summary(slug) {
      const [found] = await readSummaries(
        and(published, eq(unofficialTournaments.slug, slug))!
      );
      return found && { ...found.summary, listed: found.listing.listed };
    },
  };
}
