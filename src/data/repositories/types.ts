import type { ClubId } from "../clubs.js";
import type { ArchivedTournament } from "../../domain/archived-tournament.js";
import type { AnnualTableEntry } from "../../domain/annual-table.js";
import type { PairRecord } from "../../domain/player-record.js";
import type { CategoriaOficial, Player } from "../../domain/player.js";
import type {
  CategoryRow,
  OfficialWrites,
  PositionRow,
} from "../../domain/player-official-change.js";

/** A frozen tournament as stored in the archive, with its display metadata. */
export type ArchiveRecord = ArchivedTournament & {
  fecha: string;
  edition: string;
  hostClubName: string;
  clubId: ClubId;
  alcance: string;
  /** The host club's logo path. Always set from D1; one archive file lacks it. */
  clubLogo?: string;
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

/** A player in the admin list, with their category history (by `desde`). */
export type PlayerListEntry = PlayerRecord & {
  categorias: CategoriaOficial[];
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

/** Only finished tournaments listed in the archive registry; never the active one. */
export interface ArchivedTournamentRepository {
  list(): Promise<ArchiveRecord[]>;
}

/**
 * A finished tournament without its matches: what periods
 * (`buildPeriodViews`) and the public profile rule (`hasPublicProfile`) read.
 * `partidos` holds only the first match's date, which is all
 * `tournamentDate` reads, or nothing when no match is dated.
 */
export type TournamentOutline = {
  slug: string;
  nombre: string;
  edition: string;
  partidos: { fecha: string }[];
  /** The two player slugs of each pair the outline was read with. */
  parejas: { jugadores: [string, string] }[];
};

/**
 * Finished tournaments as outlines, slugs and full records. Outlines come
 * newest first, in `list()` order. The public pages read through
 * `PublicPageReads` instead; `/jugadores` still reads `playerSlugs`.
 */
export interface PublicTournamentRepository {
  /**
   * Every finished tournament as an outline. `parejas` lists every pair with
   * `withPlayers`, and is empty otherwise.
   */
  outlines(options?: { withPlayers?: boolean }): Promise<TournamentOutline[]>;
  /**
   * The finished tournaments the player with this slug played, as outlines
   * whose `parejas` are that player's own pairs.
   */
  outlinesOf(playerSlug: string): Promise<TournamentOutline[]>;
  /** The slugs of the players who played a finished tournament, any order. */
  playerSlugs(): Promise<string[]>;
  /**
   * The finished tournaments with these slugs, in full, in the order given.
   * Unknown or not finished slugs are left out.
   */
  records(slugs: readonly string[]): Promise<ArchiveRecord[]>;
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
 * A finished tournament without its pairs and matches, as the `/torneos`
 * list and a tournament page's server shell show it.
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
};

/**
 * Finished tournaments read for one page: summaries without pairs or
 * matches, or a single whole tournament. Never a draft or a tournament in
 * progress.
 */
export interface FinishedTournamentRepository {
  /** Every finished tournament, newest first by its first match. */
  summaries(): Promise<TournamentSummary[]>;
  /** The summary of the finished tournament with this slug, or `undefined`. */
  summary(slug: string): Promise<TournamentSummary | undefined>;
  /** The finished tournament with this slug, or `undefined`. */
  get(slug: string): Promise<ArchiveRecord | undefined>;
}

/** Who may use the admin. The login authenticates; this authorizes. */
export interface AdminRepository {
  /** Whether the email is an admin. Case and surrounding spaces are ignored. */
  isAdmin(email: string): Promise<boolean>;
}
