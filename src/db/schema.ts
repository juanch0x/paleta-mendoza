import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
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
 * A match stage (fase). A lower `sort_order` comes earlier in a tournament.
 * Orders leave gaps (10 to 50) so a new stage between two others is one
 * `INSERT` in a migration. Rows are inserted by a migration
 * (`drizzle/0006_seed_stages.sql`); ids and names stay in Spanish.
 */
export const stages = sqliteTable("stages", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().unique(),
});

export type StageRow = typeof stages.$inferSelect;

export const TOURNAMENT_STATUSES = [
  "draft",
  "in_progress",
  "finished",
] as const;

/** The federation scoring a tournament gets when it does not set its own. */
export const DEFAULT_TOURNAMENT_SCORING = '{"bestOf":3,"targets":[12,12,7]}';

/**
 * A federation tournament. `name` is the full display name, edition
 * included ("Clausura · Villa Emilia"). There is no date column: dates are
 * derived from the matches. Only one tournament may be `in_progress` at a
 * time (partial unique index). `delay_minutes`, `notice` and
 * `notice_updated_at` are for the live tournament (phase 4).
 */
export const tournaments = sqliteTable(
  "tournaments",
  {
    id: integer("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    clubId: text("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "restrict" }),
    status: text("status", { enum: TOURNAMENT_STATUSES })
      .notNull()
      .default("draft"),
    scoring: text("scoring").notNull().default(DEFAULT_TOURNAMENT_SCORING),
    delayMinutes: integer("delay_minutes"),
    notice: text("notice"),
    noticeUpdatedAt: text("notice_updated_at"),
  },
  table => [
    check(
      "tournaments_status",
      sql`${table.status} IN ('draft', 'in_progress', 'finished')`
    ),
    // Guarded like `matches.sets`: `json_type` raises on invalid JSON.
    check(
      "tournaments_scoring_json",
      sql`CASE WHEN json_valid(${table.scoring}) THEN json_type(${table.scoring}) = 'object' ELSE 0 END`
    ),
    // `IS NULL OR`: typeof(NULL) is 'null', so without it a tournament with
    // no delay would fail. typeof refuses a text or real delay that SQLite's
    // INTEGER affinity could not convert.
    check(
      "tournaments_delay_minutes",
      sql`${table.delayMinutes} IS NULL OR (typeof(${table.delayMinutes}) = 'integer' AND ${table.delayMinutes} >= 0)`
    ),
    uniqueIndex("tournaments_single_in_progress")
      .on(table.status)
      .where(sql`status = 'in_progress'`),
    index("tournaments_club_id_idx").on(table.clubId),
  ]
);

export type TournamentRow = typeof tournaments.$inferSelect;

/**
 * A pair (pareja) in one category of a tournament. A player is in at most
 * one pair per tournament and category, but may play several categories.
 * That rule (triggers) and the unordered (A, B) / (B, A) uniqueness (an
 * expression index) live in `drizzle/0007_pairs_player_rules.sql`, because
 * drizzle-kit cannot express them. `UNIQUE (id, tournament_id, category_id)`
 * is the target of the composite foreign keys from `matches`.
 */
export const pairs = sqliteTable(
  "pairs",
  {
    id: integer("id").primaryKey(),
    tournamentId: integer("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "restrict" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    zone: text("zone"),
    player1Id: integer("player_1_id")
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
    player2Id: integer("player_2_id")
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
  },
  table => [
    check(
      "pairs_distinct_players",
      sql`${table.player1Id} <> ${table.player2Id}`
    ),
    check(
      "pairs_zone",
      sql`${table.zone} IS NULL OR (length(${table.zone}) = 1 AND ${table.zone} GLOB '[A-Z0-9]')`
    ),
    uniqueIndex("pairs_id_tournament_category_unique").on(
      table.id,
      table.tournamentId,
      table.categoryId
    ),
    index("pairs_tournament_category_zone_idx").on(
      table.tournamentId,
      table.categoryId,
      table.zone
    ),
    index("pairs_player_1_id_idx").on(table.player1Id),
    index("pairs_player_2_id_idx").on(table.player2Id),
  ]
);

export type PairRow = typeof pairs.$inferSelect;

/**
 * A match (partido), numbered within its tournament. A side is a pair of the
 * same tournament and category (composite foreign key) or NULL, "a definir";
 * a NULL side skips the foreign key. `sets` is a JSON array and requires
 * both sides. `scheduled_at` is `YYYY-MM-DDTHH:MM`, Mendoza local time.
 * `version`, `updated_by` and `updated_at` are for the live score (phase 4).
 *
 * The `sets` CHECK tests `json_valid` first because `json_type` raises
 * "malformed JSON" on invalid text instead of failing the CHECK. The
 * `scheduled_at` CHECK round-trips the value through `strftime`, so it must
 * be a real date and time in exactly that format (2026-02-30, 29:30, seconds
 * or a trailing Z come back different or NULL). `IS`, not `=`, because a
 * NULL from `strftime` would otherwise pass. A GLOB cannot do this, and D1
 * refuses GLOB patterns over 50 bytes anyway.
 */
export const matches = sqliteTable(
  "matches",
  {
    id: integer("id").primaryKey(),
    tournamentId: integer("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "restrict" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    stageId: text("stage_id")
      .notNull()
      .references(() => stages.id, { onDelete: "restrict" }),
    number: integer("number").notNull(),
    zone: text("zone"),
    scheduledAt: text("scheduled_at"),
    note: text("note"),
    sets: text("sets"),
    sideAPairId: integer("side_a_pair_id"),
    sideBPairId: integer("side_b_pair_id"),
    version: integer("version").notNull().default(0),
    updatedBy: text("updated_by"),
    updatedAt: text("updated_at"),
  },
  table => [
    foreignKey({
      name: "matches_side_a_pair_fk",
      columns: [table.sideAPairId, table.tournamentId, table.categoryId],
      foreignColumns: [pairs.id, pairs.tournamentId, pairs.categoryId],
    }).onDelete("restrict"),
    foreignKey({
      name: "matches_side_b_pair_fk",
      columns: [table.sideBPairId, table.tournamentId, table.categoryId],
      foreignColumns: [pairs.id, pairs.tournamentId, pairs.categoryId],
    }).onDelete("restrict"),
    uniqueIndex("matches_tournament_number_unique").on(
      table.tournamentId,
      table.number
    ),
    check(
      "matches_distinct_sides",
      sql`${table.sideAPairId} <> ${table.sideBPairId}`
    ),
    check(
      "matches_sets_need_sides",
      sql`${table.sets} IS NULL OR (${table.sideAPairId} IS NOT NULL AND ${table.sideBPairId} IS NOT NULL)`
    ),
    check(
      "matches_sets_json_array",
      sql`${table.sets} IS NULL OR (CASE WHEN json_valid(${table.sets}) THEN json_type(${table.sets}) = 'array' ELSE 0 END)`
    ),
    check(
      "matches_scheduled_at",
      sql`${table.scheduledAt} IS NULL OR strftime('%Y-%m-%dT%H:%M', ${table.scheduledAt}) IS ${table.scheduledAt}`
    ),
    check(
      "matches_zone",
      sql`${table.zone} IS NULL OR (length(${table.zone}) = 1 AND ${table.zone} GLOB '[A-Z0-9]')`
    ),
    check(
      "matches_grupo_has_zone",
      sql`${table.stageId} <> 'grupo' OR ${table.zone} IS NOT NULL`
    ),
    index("matches_tournament_scheduled_at_idx").on(
      table.tournamentId,
      table.scheduledAt
    ),
    index("matches_tournament_category_stage_idx").on(
      table.tournamentId,
      table.categoryId,
      table.stageId
    ),
    index("matches_side_a_pair_id_idx").on(table.sideAPairId),
    index("matches_side_b_pair_id_idx").on(table.sideBPairId),
  ]
);

export type MatchRow = typeof matches.$inferSelect;

// Better Auth tables (src/server/auth/), generated with `pnpm auth:schema`
// (the Better Auth CLI `generate`) and pasted here, with two hand edits: the
// foreign keys restrict instead of cascade (users are never deleted, only
// banned), and the Drizzle `relations` are left out (the adapter does not
// need them). Column names are Better Auth's; keep them when regenerating.
// The admin plugin adds `role`, `banned`, `ban_reason` and `ban_expires` to
// `user` and `impersonated_by` to `session`. Roles: src/server/auth/roles.ts.

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .default(false)
    .notNull(),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  role: text("role"),
  banned: integer("banned", { mode: "boolean" }).default(false),
  banReason: text("ban_reason"),
  banExpires: integer("ban_expires", { mode: "timestamp_ms" }),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    impersonatedBy: text("impersonated_by"),
  },
  table => [index("session_userId_idx").on(table.userId)]
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp_ms",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  table => [index("account_userId_idx").on(table.userId)]
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  table => [index("verification_identifier_idx").on(table.identifier)]
);

export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

/**
 * Which operators may run which tournament (issue 26; spec, "Assignment"):
 * many-to-many, assigned and removed by the admin on the tournament screen.
 * The composite primary key makes a second assignment of the same operator
 * impossible. There is no `expires_at`: access already ends when the
 * tournament finishes and when the operator is deactivated, and the row
 * stays for history. `user_id` is Better Auth's `user.id`, referenced by id
 * only. The primary key serves the per-tournament check; the index serves
 * an operator's Torneos list.
 */
export const tournamentOperators = sqliteTable(
  "tournament_operators",
  {
    tournamentId: integer("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "restrict" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
  },
  table => [
    primaryKey({ columns: [table.tournamentId, table.userId] }),
    index("tournament_operators_user_id_idx").on(table.userId),
  ]
);

// Unofficial tournaments (eventos), phase 5: docs/adr/0001-replace-sheets-with-d1.md
// ("Unofficial", amended 2026-12-18) and issue 32. They mirror the federation
// tables and share `clubs`, `players`, `stages` and Better Auth's `user`.

/**
 * An unofficial tournament (evento). Like `tournaments`, without `scoring`:
 * each evento category has its own. There is no single-in-progress index:
 * several eventos can be `in_progress` at once, and alongside a federation
 * tournament in progress.
 *
 * `listed` (issue 44): 1 when `/eventos` and the evento sitemap show it, 0
 * when it is public by link only (a cuadrangular). The admin sets it on
 * every create, unticked by default; the column default of 1 only covers
 * the rows that existed before the column (and code that predates it).
 */
export const unofficialTournaments = sqliteTable(
  "unofficial_tournaments",
  {
    id: integer("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    clubId: text("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "restrict" }),
    status: text("status", { enum: TOURNAMENT_STATUSES })
      .notNull()
      .default("draft"),
    delayMinutes: integer("delay_minutes"),
    notice: text("notice"),
    noticeUpdatedAt: text("notice_updated_at"),
    listed: integer("listed").notNull().default(1),
  },
  table => [
    check(
      "unofficial_tournaments_status",
      sql`${table.status} IN ('draft', 'in_progress', 'finished')`
    ),
    check(
      "unofficial_tournaments_delay_minutes",
      sql`${table.delayMinutes} IS NULL OR (typeof(${table.delayMinutes}) = 'integer' AND ${table.delayMinutes} >= 0)`
    ),
    check("unofficial_tournaments_listed", sql`${table.listed} IN (0, 1)`),
    index("unofficial_tournaments_club_id_idx").on(table.clubId),
  ]
);

export type UnofficialTournamentRow = typeof unofficialTournaments.$inferSelect;

/**
 * A category of one evento ("Núcleo A", "Goma B"). Names are free and repeat
 * across eventos, so the id is an integer. `scoring` has the shape of
 * `tournaments.scoring` (`{"bestOf":1,"targets":[21]}`). `UNIQUE (id,
 * tournament_id)` is the target of the composite foreign keys from
 * `unofficial_pairs` and `unofficial_matches`.
 */
export const unofficialCategories = sqliteTable(
  "unofficial_categories",
  {
    id: integer("id").primaryKey(),
    tournamentId: integer("tournament_id")
      .notNull()
      .references(() => unofficialTournaments.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    scoring: text("scoring").notNull(),
    sortOrder: integer("sort_order").notNull(),
  },
  table => [
    check(
      "unofficial_categories_scoring_json",
      sql`CASE WHEN json_valid(${table.scoring}) THEN json_type(${table.scoring}) = 'object' ELSE 0 END`
    ),
    uniqueIndex("unofficial_categories_tournament_name_unique").on(
      table.tournamentId,
      table.name
    ),
    uniqueIndex("unofficial_categories_id_tournament_unique").on(
      table.id,
      table.tournamentId
    ),
  ]
);

export type UnofficialCategoryRow = typeof unofficialCategories.$inferSelect;

/**
 * A pair in one category of an evento. Mirrors `pairs`, with one exception:
 * there is no one-pair-per-player-per-category trigger, because in an evento
 * a player may be in several pairs of one category (owner, 2026-12-18). The
 * unordered (A, B) / (B, A) uniqueness is an expression index in
 * `drizzle/0011_unofficial_pairs_unordered_players.sql`. The category must
 * belong to the same evento (composite foreign key).
 */
export const unofficialPairs = sqliteTable(
  "unofficial_pairs",
  {
    id: integer("id").primaryKey(),
    tournamentId: integer("tournament_id")
      .notNull()
      .references(() => unofficialTournaments.id, { onDelete: "restrict" }),
    categoryId: integer("category_id").notNull(),
    zone: text("zone"),
    player1Id: integer("player_1_id")
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
    player2Id: integer("player_2_id")
      .notNull()
      .references(() => players.id, { onDelete: "restrict" }),
  },
  table => [
    foreignKey({
      name: "unofficial_pairs_category_fk",
      columns: [table.categoryId, table.tournamentId],
      foreignColumns: [
        unofficialCategories.id,
        unofficialCategories.tournamentId,
      ],
    }).onDelete("restrict"),
    check(
      "unofficial_pairs_distinct_players",
      sql`${table.player1Id} <> ${table.player2Id}`
    ),
    check(
      "unofficial_pairs_zone",
      sql`${table.zone} IS NULL OR (length(${table.zone}) = 1 AND ${table.zone} GLOB '[A-Z0-9]')`
    ),
    uniqueIndex("unofficial_pairs_id_tournament_category_unique").on(
      table.id,
      table.tournamentId,
      table.categoryId
    ),
    index("unofficial_pairs_tournament_category_zone_idx").on(
      table.tournamentId,
      table.categoryId,
      table.zone
    ),
    index("unofficial_pairs_player_1_id_idx").on(table.player1Id),
    index("unofficial_pairs_player_2_id_idx").on(table.player2Id),
  ]
);

export type UnofficialPairRow = typeof unofficialPairs.$inferSelect;

/**
 * A match of an evento. Mirrors `matches` (same CHECKs, see its comment): the
 * category belongs to the same evento, and a side is a pair of the same
 * evento and category or NULL.
 */
export const unofficialMatches = sqliteTable(
  "unofficial_matches",
  {
    id: integer("id").primaryKey(),
    tournamentId: integer("tournament_id")
      .notNull()
      .references(() => unofficialTournaments.id, { onDelete: "restrict" }),
    categoryId: integer("category_id").notNull(),
    stageId: text("stage_id")
      .notNull()
      .references(() => stages.id, { onDelete: "restrict" }),
    number: integer("number").notNull(),
    zone: text("zone"),
    scheduledAt: text("scheduled_at"),
    note: text("note"),
    sets: text("sets"),
    sideAPairId: integer("side_a_pair_id"),
    sideBPairId: integer("side_b_pair_id"),
    version: integer("version").notNull().default(0),
    updatedBy: text("updated_by"),
    updatedAt: text("updated_at"),
  },
  table => [
    foreignKey({
      name: "unofficial_matches_category_fk",
      columns: [table.categoryId, table.tournamentId],
      foreignColumns: [
        unofficialCategories.id,
        unofficialCategories.tournamentId,
      ],
    }).onDelete("restrict"),
    foreignKey({
      name: "unofficial_matches_side_a_pair_fk",
      columns: [table.sideAPairId, table.tournamentId, table.categoryId],
      foreignColumns: [
        unofficialPairs.id,
        unofficialPairs.tournamentId,
        unofficialPairs.categoryId,
      ],
    }).onDelete("restrict"),
    foreignKey({
      name: "unofficial_matches_side_b_pair_fk",
      columns: [table.sideBPairId, table.tournamentId, table.categoryId],
      foreignColumns: [
        unofficialPairs.id,
        unofficialPairs.tournamentId,
        unofficialPairs.categoryId,
      ],
    }).onDelete("restrict"),
    uniqueIndex("unofficial_matches_tournament_number_unique").on(
      table.tournamentId,
      table.number
    ),
    check(
      "unofficial_matches_distinct_sides",
      sql`${table.sideAPairId} <> ${table.sideBPairId}`
    ),
    check(
      "unofficial_matches_sets_need_sides",
      sql`${table.sets} IS NULL OR (${table.sideAPairId} IS NOT NULL AND ${table.sideBPairId} IS NOT NULL)`
    ),
    check(
      "unofficial_matches_sets_json_array",
      sql`${table.sets} IS NULL OR (CASE WHEN json_valid(${table.sets}) THEN json_type(${table.sets}) = 'array' ELSE 0 END)`
    ),
    check(
      "unofficial_matches_scheduled_at",
      sql`${table.scheduledAt} IS NULL OR strftime('%Y-%m-%dT%H:%M', ${table.scheduledAt}) IS ${table.scheduledAt}`
    ),
    check(
      "unofficial_matches_zone",
      sql`${table.zone} IS NULL OR (length(${table.zone}) = 1 AND ${table.zone} GLOB '[A-Z0-9]')`
    ),
    check(
      "unofficial_matches_grupo_has_zone",
      sql`${table.stageId} <> 'grupo' OR ${table.zone} IS NOT NULL`
    ),
    index("unofficial_matches_tournament_scheduled_at_idx").on(
      table.tournamentId,
      table.scheduledAt
    ),
    index("unofficial_matches_tournament_category_stage_idx").on(
      table.tournamentId,
      table.categoryId,
      table.stageId
    ),
    index("unofficial_matches_side_a_pair_id_idx").on(table.sideAPairId),
    index("unofficial_matches_side_b_pair_id_idx").on(table.sideBPairId),
  ]
);

export type UnofficialMatchRow = typeof unofficialMatches.$inferSelect;

/**
 * Which operators may run which evento. Mirrors `tournament_operators`
 * (`drizzle/0009_tournament_operators.sql`); it replaces the ADR's
 * email-based `unofficial_operators`.
 */
export const unofficialTournamentOperators = sqliteTable(
  "unofficial_tournament_operators",
  {
    tournamentId: integer("tournament_id")
      .notNull()
      .references(() => unofficialTournaments.id, { onDelete: "restrict" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
  },
  table => [
    primaryKey({ columns: [table.tournamentId, table.userId] }),
    index("unofficial_tournament_operators_user_id_idx").on(table.userId),
  ]
);
