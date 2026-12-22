import type { ClubId } from "../clubs.js";
import type { ArchivedTournament } from "../../domain/archived-tournament.js";
import type { AnnualTableEntry } from "../../domain/annual-table.js";
import type { PairRecord } from "../../domain/player-record.js";
import type {
  CategoriaOficial,
  Player,
  PosicionAnual,
} from "../../domain/player.js";
import type {
  CategoryRow,
  OfficialWrites,
  PositionRow,
} from "../../domain/player-official-change.js";
import type { LiveStatus } from "../../domain/live-status.js";
import type { ScoringRule } from "../../domain/parse-sets.js";
import type { LiveTournament } from "../live-tournament.js";
import type { TournamentStatus } from "../../domain/tournament-admin.js";
import type { TournamentScoring } from "../../domain/tournament-scoring.js";
import type { TournamentKind } from "../../domain/tournament-kind.js";
import type { FinishedState } from "../../domain/finished-tournament.js";

/** A finished tournament in the document shape the domain uses, with its display metadata. */
export type ArchiveRecord = ArchivedTournament & {
  fecha: string;
  edition: string;
  hostClubName: string;
  clubId: ClubId;
  alcance: string;
  /** The host club's logo path, from the D1 `clubs` row. */
  clubLogo?: string;
  /** Set (true) only while it is being played (`in_progress`). */
  inProgress?: true;
  /**
   * The delay and the notice (issue 27), only while in progress: read in
   * the same query as the tournament, never a query of its own.
   */
  liveStatus?: LiveStatus;
};

/** A club as stored data. Its logo mark classes are presentation and stay in code. */
export type Club = {
  /** Slug, such as `gimnasia-y-esgrima`. */
  id: string;
  name: string;
  /** Public path of the logo, such as `/images/clubs/regatas.png`. */
  logoPath: string;
};

/** All clubs, ordered by slug. */
export interface ClubRepository {
  list(): Promise<Club[]>;
}

/** Clubs as the admin edits them. Clubs are never deleted (FKs restrict it). */
export interface ClubAdminRepository extends ClubRepository {
  /** The club with this slug, or `undefined`. */
  get(id: string): Promise<Club | undefined>;
  /** Inserts a club; `"duplicate"` when the slug is already taken. */
  create(club: Club): Promise<"created" | "duplicate">;
  /** Changes a club's name and logo; the slug never changes. */
  update(club: Club): Promise<"updated" | "not-found">;
}

/** An official federation category as stored data. */
export type Category = {
  /** Slug, equal to `categorySlug(name)`, such as `primera`. */
  id: string;
  /** The text the archives store, such as `Primera`. */
  name: string;
  /** A lower value is a higher category. Orders leave gaps (10, 20, ...). */
  sortOrder: number;
};

/** All official categories, highest first (ordered by `sortOrder`). */
export interface CategoryRepository {
  list(): Promise<Category[]>;
}

/**
 * Every registry player, ordered by `nombreOficial` (Spanish collation).
 * `id` is the slug. Category history is ordered by `desde`, positions by year.
 */
export interface PlayerRepository {
  list(): Promise<Player[]>;
}

/** A player as the admin edits them. */
export type PlayerRecord = {
  /** Stable key of URLs and archives; never changes after creation. */
  slug: string;
  name: string;
  /** The player's club, or `null` for none. */
  clubId: string | null;
};

/**
 * A player in the admin list, with their category history (by `desde`) and
 * positions (by `anio`).
 */
export type PlayerListEntry = PlayerRecord & {
  categorias: CategoriaOficial[];
  posiciones: PosicionAnual[];
};

/** A player's stored category history and positions, in any order. */
export type PlayerOfficialRows = {
  categories: CategoryRow[];
  positions: PositionRow[];
};

/** Players as the admin edits them. Players are never deleted (FKs restrict it). */
export interface PlayerAdminRepository {
  /** Every player, ordered by name (Spanish collation). */
  list(): Promise<PlayerListEntry[]>;
  /** The player with this slug, or `undefined`. */
  get(slug: string): Promise<PlayerRecord | undefined>;
  /** The player's category history and positions, or `undefined`. */
  official(slug: string): Promise<PlayerOfficialRows | undefined>;
  /**
   * Inserts a player, with their first category and position rows when
   * given; `"duplicate"` when the slug is already taken.
   */
  create(
    player: PlayerRecord,
    official?: OfficialWrites
  ): Promise<"created" | "duplicate">;
  /**
   * Changes a player's name and club (the slug never changes) and applies
   * the category and position writes, all in one batch.
   */
  update(
    player: PlayerRecord,
    official?: OfficialWrites
  ): Promise<"updated" | "not-found">;
}

/** Only finished tournaments; never a draft or the one in progress. */
export interface ArchivedTournamentRepository {
  list(): Promise<ArchiveRecord[]>;
}

/**
 * A finished tournament without its pairs and matches: what periods
 * (`buildPeriodViews`) read. `partidos` holds only the first match's date,
 * which is all `tournamentDate` reads, or nothing when no match is dated.
 */
export type TournamentOutline = {
  slug: string;
  nombre: string;
  edition: string;
  partidos: { fecha: string }[];
};

/** Who played the finished tournaments, for the player list. */
export interface PublicTournamentRepository {
  /** The slugs of the players who played a finished tournament, any order. */
  playerSlugs(): Promise<string[]>;
}

/**
 * The statistics page's request, as the URL names it: a category slug
 * (undefined for the first category) and a period path ("" for the default).
 */
export type StatisticsRequest = {
  categoria: string | undefined;
  periodo: string;
};

/** What the statistics page reads, in one round trip where the store allows. */
export type StatisticsReads = {
  /** Every finished tournament, newest first, without pairs. */
  outlines: TournamentOutline[];
  categories: Category[];
  /**
   * The annual table rows of the category and tournaments the request most
   * likely names, read in the same round trip. The page resolves the
   * request itself and uses these rows only when `categoria` and `slugs`
   * match; otherwise it asks `annualFigures`.
   */
  guess: {
    categoria: string | undefined;
    slugs: string[];
    filas: AnnualTableEntry[];
  };
};

/** What a profile page reads, in one round trip where the store allows. */
export type ProfileReads = {
  /** The player with this slug, with their category and position history. */
  player: Player | undefined;
  /** The finished tournaments they played, newest first, without pairs. */
  played: TournamentOutline[];
  categories: Category[];
  /** Their pairs in those tournaments, with each pair's figures. */
  records: PairRecord[];
};

/** What the on-demand sitemap reads, in one round trip where the store allows. */
export type SitemapReads = {
  /** The players with a public profile, by `byNombreOficial`. */
  players: string[];
  /** Every finished tournament, newest first, without pairs. */
  outlines: TournamentOutline[];
  /** Who played which finished tournament: [player slug, tournament slug]. */
  played: [string, string][];
  categories: Category[];
};

/**
 * Reads shaped for one public page each, aggregated where the data is
 * stored, so a page receives about one row per thing it shows and never a
 * match. An adapter may run a page's reads in one round trip (D1 batches
 * them). Every adapter must give what the in-memory reference gives
 * (`createInMemoryPublicReads`); the contract tests check it.
 */
export interface PublicPageReads {
  statistics(request: StatisticsRequest): Promise<StatisticsReads>;
  /**
   * The annual table rows of `categoria` over the finished tournaments with
   * these slugs, counted as `annualTableEntries` counts them (the official
   * category on the tournament date, the position of its year, the official
   * category at the period's last match date). Any order.
   */
  annualFigures(
    slugs: readonly string[],
    categoria: string
  ): Promise<AnnualTableEntry[]>;
  profile(playerSlug: string): Promise<ProfileReads>;
  sitemap(): Promise<SitemapReads>;
}

/**
 * A public tournament (finished or in progress) without its pairs and
 * matches, as the `/torneos` list and a tournament page's server shell
 * show it.
 */
export type TournamentSummary = {
  slug: string;
  nombre: string;
  /** Display date: month and year of the first match ("Noviembre 2026"). */
  fecha: string;
  /** The name before " · " ("Clausura"), as the page heading shows it. */
  edition: string;
  hostClubName: string;
  clubId: ClubId;
  /** The host club's logo path. */
  clubLogo: string;
  /** Being played now (`in_progress`); otherwise finished. */
  inProgress: boolean;
};

/**
 * The public tournaments read for one page: the finished ones and the one
 * in progress (issue 25), as summaries without pairs or matches, or a
 * single whole tournament. Never a draft: it answers as unknown. Stats,
 * profiles and annual tables read only finished tournaments, through the
 * other repositories.
 */
export interface PublishedTournamentRepository {
  /**
   * Every public tournament: the one in progress first, then the finished
   * ones newest first by their first match.
   */
  summaries(): Promise<TournamentSummary[]>;
  /** The summary of the public tournament with this slug, or `undefined`. */
  summary(slug: string): Promise<TournamentSummary | undefined>;
  /** The public tournament with this slug, or `undefined`. */
  get(slug: string): Promise<ArchiveRecord | undefined>;
}

/** A category of an evento, as its public page shows it. */
export type EventoCategory = {
  nombre: string;
  /**
   * The category's own scoring (issue 34); absent only when the stored JSON
   * is not a valid scoring, and then every scored result of the category
   * is shown as invalid (fails closed).
   */
  puntuacion?: ScoringRule;
};

/**
 * A public evento (unofficial tournament): a tournament record whose matches
 * were read under their own category's scoring, with its categories in
 * display order (`sort_order`).
 */
export type EventoRecord = ArchiveRecord & {
  categorias: EventoCategory[];
  /**
   * Whether `/eventos` lists it (issue 44). Never part of the JSON body:
   * an unlisted evento's JSON is sent with `X-Robots-Tag: noindex`.
   */
  listed: boolean;
};

/**
 * A public evento's summary, with whether it is listed (issue 44): an
 * unlisted one answers by its link, and its pages are marked `noindex`.
 */
export type EventoSummary = TournamentSummary & { listed: boolean };

/**
 * The public eventos (finished or in progress), read from the
 * `unofficial_*` tables: the same reads as {@link PublishedTournamentRepository},
 * never a draft. Eventos are never part of the federation reads (`/torneos`,
 * stats, profiles, annual tables, the live dot). `summaries()` (`/eventos`
 * and the evento sitemap) holds only the listed ones (`isListedEvento`);
 * `summary` and `get` answer for any public evento, listed or not.
 */
export interface PublishedEventoRepository
  extends PublishedTournamentRepository {
  /** The summary of the public evento with this slug, or `undefined`. */
  summary(slug: string): Promise<EventoSummary | undefined>;
  /** The public evento with this slug, or `undefined`. */
  get(slug: string): Promise<EventoRecord | undefined>;
}

/**
 * The federation tournament in progress, for the header's live dot (issue
 * 28). There is at most one (the store enforces it), so this is one small
 * read.
 */
export interface LiveTournamentRepository {
  /** The tournament in progress, or `undefined` when none is. */
  inProgress(): Promise<LiveTournament | undefined>;
}

/** A federation tournament in the admin's list, any status. */
export type TournamentListEntry = {
  /** Stable key of URLs; never changes after creation. */
  slug: string;
  name: string;
  clubId: string;
  clubName: string;
  status: TournamentStatus;
};

/** A federation tournament as the admin's tournament screen shows it. */
export type TournamentAdminRecord = TournamentListEntry & {
  /** The stored scoring, or `undefined` when it is not a valid one. */
  scoring: TournamentScoring | undefined;
  /** Whether any of its matches has a result (`sets` is set). */
  hasResults: boolean;
  /**
   * The user ids of the operators assigned to it (issue 26), read in the
   * same query as the rest, so the per-request assignment check costs no
   * extra read. Any order.
   */
  operatorIds: string[];
  /**
   * The delay and the notice of the tournament in progress (issue 27),
   * `null` when there is none, read in the same query as the rest.
   */
  delayMinutes: number | null;
  notice: string | null;
  /** When the notice last changed, an ISO instant; `null` without one. */
  noticeUpdatedAt: string | null;
  /**
   * An evento read for the pairs, matches and results screens (issue 37):
   * `"evento"`. Absent for a federation tournament.
   */
  kind?: TournamentKind;
  /**
   * An evento's scoring per category (its text id): a result is checked
   * against its match's category's (`scoringOfMatch`). Absent for a
   * federation tournament, whose one scoring is `scoring`.
   */
  categoryScorings?: Record<string, TournamentScoring | undefined>;
};

/**
 * The operators assigned to the tournaments of one kind (issue 26 for the
 * federation, issue 38 for eventos): `tournament_operators` or
 * `unofficial_tournament_operators`, the same statements on both
 * (`KIND_TABLES`). Every write is one guarded statement.
 */
export interface OperatorAssignments {
  /**
   * The tournaments an operator is assigned to (`userId` is their
   * `user.id`) that are in `draft` or `in_progress`, newest first: an
   * operator's Torneos or Eventos list. Never a finished one.
   */
  listAssignedTo(userId: string): Promise<TournamentListEntry[]>;
  /**
   * Assigns the operator `userId` to a tournament that is not finished.
   * `"assigned"` when a row was added; `"not-assigned"` when none was:
   * they were already assigned (never a second row), or the tournament
   * finished meanwhile. The caller checks that `userId` is an active
   * operator first; the foreign key refuses an unknown id: that is
   * `"unknown-operator"` (the account was deleted meanwhile).
   */
  assignOperator(assignment: {
    slug: string;
    userId: string;
  }): Promise<"assigned" | "not-assigned" | "unknown-operator">;
  /**
   * Removes the operator `userId` from a tournament that is not finished.
   * `"not-removed"` when there was nothing to remove or it finished.
   */
  removeOperator(assignment: {
    slug: string;
    userId: string;
  }): Promise<"removed" | "not-removed">;
}

/**
 * Federation tournaments as the admin creates and edits them, in any
 * status. Tournaments are never deleted here. The edits are guarded in the
 * store itself, so a tournament that changed status (or got a result)
 * between the page's check and the write is not changed.
 */
export interface TournamentAdminRepository
  extends OperatorAssignments,
    TournamentLifecycle {
  /** Every tournament, newest first. */
  list(): Promise<TournamentListEntry[]>;
  /** The slugs of every tournament, any order. */
  slugs(): Promise<string[]>;
  /** The tournament with this slug, or `undefined`. */
  get(slug: string): Promise<TournamentAdminRecord | undefined>;
  /** Inserts a draft; `"duplicate"` when the slug is already taken. */
  create(tournament: {
    slug: string;
    name: string;
    clubId: string;
    scoring: TournamentScoring;
  }): Promise<"created" | "duplicate">;
  /**
   * Changes the name and club of a tournament that is not finished (the
   * slug never changes); `"not-editable"` when there is no such tournament.
   */
  updateDetails(tournament: {
    slug: string;
    name: string;
    clubId: string;
  }): Promise<"updated" | "not-editable">;
  /**
   * Changes the scoring of a draft and, in the same write, deletes every
   * loaded result of it (sets cleared, matches back to scheduled, `version`
   * bumped, `updated_by` stamped). Only while the tournament still has
   * exactly `expectedResults` results, the count the admin confirmed, or
   * none at all; `deleted` is how many went (0 when none was left).
   * `"not-editable"` otherwise (not a draft, or the count changed).
   */
  updateScoring(tournament: {
    slug: string;
    scoring: TournamentScoring;
    expectedResults: number;
    updatedBy: string;
  }): Promise<{ deleted: number } | "not-editable">;
  /** The tournament in progress (there is at most one), or `undefined`. */
  inProgress(): Promise<{ slug: string; name: string } | undefined>;
}

/**
 * The status changes (issue 25) and the delay and notice (issue 27) of the
 * tournaments of one kind: the federation's and the eventos' run the same
 * guarded statements (`KIND_TABLES`). Every write is one statement whose
 * `WHERE` holds its rule.
 */
export interface TournamentLifecycle {
  /**
   * `draft` to `in_progress`, while it has at least one pair and one match;
   * `"not-startable"` otherwise. `"busy"` only for the federation, when
   * another tournament is already in progress (the store's one-in-progress
   * rule refused it); eventos have no such rule (issue 39).
   */
  start(slug: string): Promise<"started" | "not-startable" | "busy">;
  /**
   * `in_progress` to `finished`, clearing the delay and the notice, while
   * it has a pair and a match, every match has a result and every category
   * (of its pairs or matches) has a final; `"not-finishable"` otherwise.
   */
  finish(slug: string): Promise<"finished" | "not-finishable">;
  /**
   * Sets the delay and the notice of a tournament in progress (issue 27);
   * `null` clears each. `"not-in-progress"` when it is not in progress
   * (it finished or went back to draft meanwhile): nothing written.
   */
  updateLiveStatus(tournament: {
    slug: string;
    delayMinutes: number | null;
    notice: string | null;
    noticeUpdatedAt: string | null;
  }): Promise<"updated" | "not-in-progress">;
  /**
   * Clears the notice and its time of a tournament in progress, keeping
   * its delay; `"not-in-progress"` when it is not in progress.
   */
  clearNotice(slug: string): Promise<"cleared" | "not-in-progress">;
  /**
   * `in_progress` to `draft`, keeping every result and clearing the delay
   * and the notice; `"not-in-progress"` when it is not in progress.
   */
  returnToDraft(slug: string): Promise<"returned" | "not-in-progress">;
}

/** A category of an evento as the admin's evento screen shows it. */
export type EventoCategoryAdmin = {
  id: number;
  name: string;
  sortOrder: number;
  /** The stored scoring, or `undefined` when it is not a valid one. */
  scoring: TournamentScoring | undefined;
  /** How many pairs and matches it has, and how many of those have a result. */
  pairs: number;
  matches: number;
  results: number;
};

/** An evento in the admin's list, with whether `/eventos` lists it. */
export type EventoListEntry = TournamentListEntry & { listed: boolean };

/** An evento as the admin's evento screen shows it. */
export type EventoAdminRecord = EventoListEntry & {
  /** The assigned operators' ids (issue 38), read in the same query. Any order. */
  operatorIds: string[];
  /** Whether any of its matches has a result. */
  hasResults: boolean;
  /** Its categories in their order (`sort_order`, then id). */
  categories: EventoCategoryAdmin[];
  /**
   * The delay and the notice of the evento in progress (issue 39, as
   * issue 27), `null` when there is none.
   */
  delayMinutes: number | null;
  notice: string | null;
  /** When the notice last changed, an ISO instant; `null` without one. */
  noticeUpdatedAt: string | null;
};

/**
 * Eventos (unofficial tournaments) as the admin creates and edits them
 * (issue 36), in any status. Never deleted here. Like
 * {@link TournamentAdminRepository}, each write puts its rule in the
 * statement itself: the name and club change while the evento is not
 * finished; its categories (the set, their names, order and scoring) only
 * while it is a draft.
 */
export interface EventoAdminRepository
  extends OperatorAssignments,
    TournamentLifecycle {
  /** Every evento, newest first. */
  list(): Promise<EventoListEntry[]>;
  /** The slugs of every evento, any order. */
  slugs(): Promise<string[]>;
  /** The evento with this slug, with its categories, or `undefined`. */
  get(slug: string): Promise<EventoAdminRecord | undefined>;
  /** Inserts a draft; `"duplicate"` when the slug is already taken. */
  create(evento: {
    slug: string;
    name: string;
    clubId: string;
    /** "Mostrar en la lista de eventos" (issue 44), always given. */
    listed: boolean;
  }): Promise<"created" | "duplicate">;
  /**
   * As {@link TournamentAdminRepository.updateDetails}, with the listing
   * (issue 44) from the same form: never once finished.
   */
  updateDetails(evento: {
    slug: string;
    name: string;
    clubId: string;
    listed: boolean;
  }): Promise<"updated" | "not-editable">;
  /**
   * Whether `/eventos` lists the evento (issue 44), in any status, a
   * finished one included (owner, 2026-12-22). `"not-found"`: no evento
   * has that slug.
   */
  updateListing(evento: {
    slug: string;
    listed: boolean;
  }): Promise<"updated" | "not-found">;
  /**
   * Adds a category last, to a draft. `"duplicate"`: another category of
   * the evento has that exact name; `"not-editable"`: not a draft.
   */
  addCategory(category: {
    slug: string;
    name: string;
    scoring: TournamentScoring;
  }): Promise<"added" | "duplicate" | "not-editable">;
  /** Renames a category of a draft; answers as `addCategory`. */
  renameCategory(category: {
    slug: string;
    categoryId: number;
    name: string;
  }): Promise<"renamed" | "duplicate" | "not-editable">;
  /**
   * Puts the categories of a draft in `order` (their ids), numbering them
   * from 1, only while they still are exactly `expected` (each id with its
   * `sortOrder`, as read): `"not-editable"` otherwise.
   */
  reorderCategories(categories: {
    slug: string;
    expected: { id: number; sortOrder: number }[];
    order: number[];
  }): Promise<"reordered" | "not-editable">;
  /**
   * Removes a category of a draft that has no pair and no match;
   * `"not-removable"` otherwise.
   */
  removeCategory(category: {
    slug: string;
    categoryId: number;
  }): Promise<"removed" | "not-removable">;
  /**
   * The issue 25 scoring change for one category of a draft: as
   * {@link TournamentAdminRepository.updateScoring}, with the results of
   * that category only.
   */
  updateCategoryScoring(category: {
    slug: string;
    categoryId: number;
    scoring: TournamentScoring;
    expectedResults: number;
    updatedBy: string;
  }): Promise<{ deleted: number } | "not-editable">;
}

/** A player of a pair, as the admin's pairs list shows them. */
export type PairPlayerName = { slug: string; name: string };

/** A pair of a tournament as the admin lists and edits it. */
export type PairAdminEntry = {
  id: number;
  categoryId: string;
  /** One letter or digit, or `null`. */
  zone: string | null;
  player1: PairPlayerName;
  player2: PairPlayerName;
  /** Whether any match has this pair on a side. */
  usedByMatches: boolean;
  /** How many of those matches have a result (`sets` is set). */
  resultCount: number;
  /**
   * Whether a match with a zone (a group match) with a result has this
   * pair on a side: its zone is then fixed. Missing reads as `false`.
   */
  zoneHasResults?: boolean;
};

/** A registry player as the pair selector offers them. */
export type PairPlayerOption = PairPlayerName & {
  /** The player's club name, to tell apart players with the same name. */
  clubName?: string;
};

/** A pair to write, with its players by slug. */
export type PairWrite = {
  tournamentSlug: string;
  categoryId: string;
  zone: string | null;
  player1: string;
  player2: string;
  /**
   * Only while the tournament is still a draft (an operator's write, issue
   * 26); otherwise any status but finished (the admin's).
   */
  onlyInDraft?: boolean;
} & FinishedWrite;

/**
 * A write to a finished tournament (issue 30): the stamp of the state the
 * handler checked the change against (`MatchAdminRepository.finishedState`).
 * The write lands only while the tournament is still finished and its
 * stamp is the same, so a correction saved in between (another tab) makes
 * it change nothing. Without a stamp, a finished tournament is never
 * written.
 */
export type FinishedWrite = { finishedStamp?: string };

/**
 * What the finish checks read of a finished tournament (its pairs and
 * matches), read together, with its stamp: a text that changes with any
 * write to its matches or to its pairs' categories. Only the server
 * compares it; it never reaches a form.
 */
export type FinishedTournamentState = FinishedState & { stamp: string };

/**
 * The pairs of a tournament as the admin creates and edits them. Pairs are
 * never deleted here. The writes are guarded in the store: a tournament
 * that finished between the page's check and the write, or a pair that is
 * not in it, is not changed (`"not-editable"`), and a write the store's own
 * rules refuse (a player paired meanwhile, a category change while a match
 * uses the pair) is `"conflict"`, never a raw error.
 */
export interface PairAdminRepository {
  /**
   * The pairs of the tournament with this slug, in creation order; only
   * those of `categoryId` when given.
   */
  list(tournamentSlug: string, categoryId?: string): Promise<PairAdminEntry[]>;
  /** How many pairs each category of the tournament has; absent is none. */
  categoryCounts(
    tournamentSlug: string
  ): Promise<{ categoryId: string; count: number }[]>;
  /** Every registry player, by name (Spanish collation). */
  players(): Promise<PairPlayerOption[]>;
  /** The official categories, highest first. */
  categories(tournamentSlug: string): Promise<Category[]>;
  create(pair: PairWrite): Promise<"created" | "conflict" | "not-editable">;
  /**
   * Changes the pair `id` of the tournament: category, players and zone.
   * With `expectedResults`, only while its matches have exactly that many
   * results (the count the user confirmed before new players move them).
   */
  update(
    pair: PairWrite & { id: number; expectedResults?: number }
  ): Promise<"updated" | "conflict" | "not-editable">;
}

/** A side of a match: its pair and the pair's registry names. */
export type MatchSideEntry = { pairId: number; name: string };

/** A match of a tournament as the admin lists and edits it. */
export type MatchAdminEntry = {
  id: number;
  /** Unique within the tournament. */
  number: number;
  categoryId: string;
  stageId: string;
  /** One letter or digit, or `null`. */
  zone: string | null;
  /** `YYYY-MM-DDTHH:MM`, Mendoza local time, or `null` when not set. */
  scheduledAt: string | null;
  note: string | null;
  /** `null` is "a definir". */
  sideA: MatchSideEntry | null;
  sideB: MatchSideEntry | null;
  /** The result, or `null` when the match has none (`sets` is NULL). */
  sets: [number, number][] | null;
  /** Bumped by every write; the result form's conflict check (issue 24). */
  version: number;
  /** When the panel last wrote it (UTC ISO), or `null` (imported). */
  updatedAt: string | null;
};

/**
 * What a form saw of the match it writes: a write holds only while the
 * match still has all three. The version alone is not enough: the id of a
 * deleted newest match is reused by the next insert (no AUTOINCREMENT),
 * which starts at version 1 again.
 */
export type MatchGuard = {
  expectedVersion: number;
  expectedUpdatedAt: string | null;
  expectedNumber: number;
};

/**
 * One match as its result screen reads it: the admin entry plus the names
 * of its category and stage, so the screen (and the card it sends back to
 * the list) needs no other read.
 */
export type MatchResultEntry = MatchAdminEntry & {
  categoryName: string;
  stageName: string;
};

/**
 * A match's final result to write (issue 24): its sets, as `parseSets`
 * accepts them for `scoring`, and its note. `updatedBy` is the user's id.
 * The write holds only while the tournament's stored scoring is still
 * `scoring` (the one the sets were checked against).
 */
export type ResultWrite = MatchGuard &
  FinishedWrite & {
    tournamentSlug: string;
    id: number;
    sets: [number, number][];
    note: string | null;
    scoring: TournamentScoring;
    updatedBy: string;
  };

/**
 * A match as the list's filters, day strip and "Falta resultado" count see
 * it, without names: what the result screen reads again after a save (no
 * join to pairs and players). `ready`: both sides are set.
 */
export type MatchListFacts = Pick<
  MatchAdminEntry,
  "id" | "number" | "categoryId" | "scheduledAt" | "sets"
> & { ready: boolean };

/** A match stage, in tournament order. */
export type MatchStage = { id: string; name: string; sortOrder: number };

/** A pair as a side select offers it, with its zone (`null`: none). */
export type MatchPairOption = {
  id: number;
  categoryId: string;
  name: string;
  zone: string | null;
};

/**
 * A match to write. `updatedBy` is the user's id. There is no number: a new
 * match gets the next number of its tournament from the store, and an edit
 * keeps it.
 */
export type MatchWrite = {
  tournamentSlug: string;
  categoryId: string;
  stageId: string;
  zone: string | null;
  scheduledAt: string;
  sideA: number | null;
  sideB: number | null;
  note: string | null;
  updatedBy: string;
} & FinishedWrite;

/**
 * The matches of a tournament as the admin creates, edits and deletes them.
 * Every write sets `updated_by` and `updated_at` and bumps `version`. The
 * writes are guarded in the store: a tournament that finished, or a match
 * that is not in it or changed since it was read (another `version`), is
 * not changed (`"not-editable"`), and a write the store's own rules refuse
 * (a side of another category, or another match of the tournament at the
 * same time, `sameTimeMatch`) is `"conflict"`, never a raw error. A match
 * with a result is never deleted.
 */
export interface MatchAdminRepository {
  /** Every match of the tournament with its side names, by date and number. */
  list(tournamentSlug: string): Promise<MatchAdminEntry[]>;
  /** How many matches the tournament has, and how many have no result. */
  counts(
    tournamentSlug: string
  ): Promise<{ total: number; withoutResult: number }>;
  /** Every stage, in tournament order. */
  stages(): Promise<MatchStage[]>;
  /** The tournament's pairs with their names, for the side selects. */
  pairOptions(tournamentSlug: string): Promise<MatchPairOption[]>;
  /** Never in a finished tournament, even with a stamp: it has no result. */
  create(
    match: MatchWrite
  ): Promise<{ created: number } | "conflict" | "not-editable">;
  /**
   * Changes the match `id` while it still is what the form saw. `sets`,
   * only for a correction that swaps the sides of a match with a result
   * (issue 30): its sets from the other side's view, written with it.
   */
  update(
    match: MatchWrite & { id: number } & MatchGuard & {
        sets?: [number, number][];
      }
  ): Promise<"updated" | "conflict" | "not-editable">;
  /** Deletes the match `id` while it has no result and is what the form saw. */
  delete(
    match: { tournamentSlug: string; id: number } & MatchGuard & FinishedWrite
  ): Promise<"deleted" | "not-deletable">;
  /**
   * What the finish checks read of the tournament with this slug, with its
   * stamp ({@link FinishedTournamentState}), in one batch; `undefined`
   * unless it is finished. Read only to check a correction (issue 30).
   */
  finishedState(
    tournamentSlug: string
  ): Promise<FinishedTournamentState | undefined>;
  /** The match `id` of the tournament, or `undefined`. One row. */
  get(
    tournamentSlug: string,
    id: number
  ): Promise<MatchResultEntry | undefined>;
  /**
   * Every match of the tournament as the list's filters see it, without
   * names: one lean query (no join to pairs or players).
   */
  facts(tournamentSlug: string): Promise<MatchListFacts[]>;
  /**
   * Writes the match's result and note while it still is what the form saw,
   * has both pairs and its tournament keeps the scoring the result was
   * checked against, in one conditional statement (no transaction).
   */
  saveResult(result: ResultWrite): Promise<"saved" | "not-editable">;
  /**
   * Clears the match's result (`sets` back to NULL: scheduled again, and
   * its pairs can change) while it still is what the form saw.
   */
  clearResult(
    match: MatchGuard & {
      tournamentSlug: string;
      id: number;
      updatedBy: string;
    }
  ): Promise<"cleared" | "not-editable">;
}
