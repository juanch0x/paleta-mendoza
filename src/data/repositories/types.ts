import type { ClubId } from "../clubs.js";
import type { ArchivedTournament } from "../../domain/archived-tournament.js";
import type { TableFigures } from "../../domain/annual-table.js";
import type {
  CategoriaOficial,
  Player,
  Posicion,
} from "../../domain/player.js";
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
 * The figures one category's annual tables rank, aggregated where the
 * tournaments are stored: one row per player and position, never a match.
 */
export type AnnualFigures = {
  filas: { jugador: string; posicion: Posicion; figures: TableFigures }[];
  /** The last match date of the tournaments; undefined when none is dated. */
  periodEnd: string | undefined;
};

/**
 * What the public player and statistics pages read, so each page reads only
 * what it shows: outlines to resolve periods and public profiles, then the
 * full records of the period shown. Outlines come newest first, in `list()`
 * order.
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
  /**
   * The annual table figures of `categoria` over the finished tournaments
   * with these slugs, counted as `annualTableEntries` counts them (the
   * official category on the tournament date, the position of its year).
   */
  annualFigures(
    slugs: readonly string[],
    categoria: string
  ): Promise<AnnualFigures>;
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
