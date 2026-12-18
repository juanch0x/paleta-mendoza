import { sql, type SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";

import type { TournamentKind } from "../../domain/tournament-kind.js";
import {
  serializeScoring,
  type TournamentScoring,
} from "../../domain/tournament-scoring.js";

// The tables of each kind of tournament (phase 5, "reuse by
// parameterizing, don't fork"), and the guarded statements both kinds run
// the same way. Every guarded statement shared by the two kinds takes its
// table names from `KIND_TABLES`, never from a literal, so a new statement
// cannot write the federation's tables from an evento's page. Tests run
// each statement on both kinds (tournament-tables.test.ts).

/** A table or column name as an SQL fragment. */
const ident = (name: string): SQL => sql`${sql.identifier(name)}`;

/** The tables of one kind, as SQL identifiers. */
export type KindTables = {
  tournaments: SQL;
  /**
   * The categories a pair or match of this kind may be in: the official
   * ones (text ids, shared by every tournament) or the evento's own
   * (integer ids, `tournament_id` names the evento).
   */
  categories: SQL;
  pairs: SQL;
  matches: SQL;
  operators: SQL;
};

export const KIND_TABLES: Record<TournamentKind, KindTables> = {
  federation: {
    tournaments: ident("tournaments"),
    categories: ident("categories"),
    pairs: ident("pairs"),
    matches: ident("matches"),
    operators: ident("tournament_operators"),
  },
  evento: {
    tournaments: ident("unofficial_tournaments"),
    categories: ident("unofficial_categories"),
    pairs: ident("unofficial_pairs"),
    matches: ident("unofficial_matches"),
    operators: ident("unofficial_tournament_operators"),
  },
};

/**
 * The `updated_at` of a write, to the millisecond: a newest match deleted
 * and created again reuses its id, version 1 and number, so `updated_at` is
 * what tells them apart.
 */
export const UPDATED_AT_NOW = sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/**
 * What one scoring belongs to. A federation tournament has one scoring,
 * on its own row; an evento has one per category, on the category's row
 * (`unofficial_categories.scoring`). This is the one place that difference
 * lives.
 */
export type ScoringTarget =
  | { kind: "federation"; slug: string }
  | { kind: "evento"; slug: string; categoryId: number };

/**
 * Where a target's scoring is stored, the column of `matches` that ties a
 * match to it, and the target's id while its tournament is a draft
 * (`NULL` otherwise: then no statement below touches anything).
 */
function scoringScope(target: ScoringTarget): {
  table: SQL;
  matchColumn: SQL;
  draftId: SQL;
} {
  if (target.kind === "federation") {
    return {
      table: KIND_TABLES.federation.tournaments,
      matchColumn: ident("tournament_id"),
      draftId: sql`(SELECT t.id FROM ${KIND_TABLES.federation.tournaments} AS t
        WHERE t.slug = ${target.slug} AND t.status = 'draft')`,
    };
  }
  return {
    table: ident("unofficial_categories"),
    matchColumn: ident("category_id"),
    draftId: sql`(SELECT c.id FROM unofficial_categories AS c
      JOIN ${KIND_TABLES.evento.tournaments} AS t ON t.id = c.tournament_id
      WHERE t.slug = ${target.slug} AND t.status = 'draft'
        AND c.id = ${target.categoryId})`,
  };
}

/**
 * The scoring change of issue 25, for either kind: two statements for one
 * batch (D1 runs it as one transaction). First the target's results go
 * (sets cleared, `version` bumped, `updated_by` and `updated_at` stamped),
 * only while its tournament is a draft and it has exactly
 * `expectedResults` results, the count the admin confirmed (uncorrelated
 * subqueries, so they are counted once, before any row changes). Then the
 * scoring, only once no result of the target is left. A count that changed
 * in between leaves both untouched, unless no result is left at all: then
 * only the scoring changes. Each statement returns the ids it changed.
 */
export function scoringChangeStatements(
  target: ScoringTarget,
  change: {
    scoring: TournamentScoring;
    expectedResults: number;
    updatedBy: string;
  }
): [clearResults: SQL, saveScoring: SQL] {
  const matches = KIND_TABLES[target.kind].matches;
  const { table, matchColumn, draftId } = scoringScope(target);
  const resultsOf = sql`(SELECT count(*) FROM ${matches} AS r
    WHERE r.${matchColumn} = ${draftId} AND r.sets IS NOT NULL)`;
  return [
    sql`UPDATE ${matches} SET
        sets = NULL,
        version = version + 1,
        updated_by = ${change.updatedBy},
        updated_at = ${UPDATED_AT_NOW}
      WHERE sets IS NOT NULL
        AND ${matchColumn} = ${draftId}
        AND ${resultsOf} = ${change.expectedResults}
      RETURNING id`,
    sql`UPDATE ${table} SET scoring = ${serializeScoring(change.scoring)}
      WHERE id = ${draftId} AND ${resultsOf} = 0
      RETURNING id`,
  ];
}

/**
 * The stored scoring a result of the match row `match` (a table name or
 * alias of the kind's matches) is checked against: its tournament's
 * (federation) or its category's (evento, `unofficial_categories.scoring`).
 * The result guard of issue 24 compares it with the scoring the sets were
 * checked against, so a scoring changed meanwhile refuses the write.
 */
export function storedScoringOf(kind: TournamentKind, match: SQL): SQL {
  if (kind === "federation") {
    return sql`(SELECT st.scoring FROM ${KIND_TABLES.federation.tournaments} AS st
      WHERE st.id = ${match}.tournament_id)`;
  }
  return sql`(SELECT sc.scoring FROM ${KIND_TABLES.evento.categories} AS sc
    WHERE sc.id = ${match}.category_id AND sc.tournament_id = ${match}.tournament_id)`;
}

/**
 * A category id as the kind's tables store it: text for the official
 * categories, an integer for an evento's. An evento id that is not a
 * positive integer is bound as `NULL`, which matches no row.
 */
export function categoryValue(
  kind: TournamentKind,
  categoryId: string
): string | number | null {
  if (kind === "federation") return categoryId;
  return /^[1-9][0-9]{0,15}$/.test(categoryId) ? Number(categoryId) : null;
}

const dialect = new SQLiteSyncDialect();

/**
 * Runs statements as one D1 batch (one transaction) and returns each one's
 * rows, in order.
 */
export async function runBatch(
  database: D1Database,
  statements: readonly SQL[]
): Promise<unknown[][]> {
  const results = await database.batch(
    statements.map(statement => {
      const query = dialect.sqlToQuery(statement);
      return database.prepare(query.sql).bind(...query.params);
    })
  );
  return results.map(result => result.results);
}
