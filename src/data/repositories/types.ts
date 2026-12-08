import type { ClubId } from "../clubs.js";
import type { ArchivedTournament } from "../../domain/archived-tournament.js";
import type { CategoriaOficial, Player } from "../../domain/player.js";

/** A frozen tournament as stored in the archive, with its display metadata. */
export type ArchiveRecord = ArchivedTournament & {
  fecha: string;
  edition: string;
  hostClubName: string;
  clubId: ClubId;
  alcance: string;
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

/** Players as the admin edits them. Players are never deleted (FKs restrict it). */
export interface PlayerAdminRepository {
  /** Every player, ordered by name (Spanish collation). */
  list(): Promise<PlayerListEntry[]>;
  /** The player with this slug, or `undefined`. */
  get(slug: string): Promise<PlayerRecord | undefined>;
  /** Inserts a player; `"duplicate"` when the slug is already taken. */
  create(player: PlayerRecord): Promise<"created" | "duplicate">;
  /** Changes a player's name and club; the slug never changes. */
  update(player: PlayerRecord): Promise<"updated" | "not-found">;
}

/** A player's category history and positions, as the admin edits them. */
export type PlayerHistory = {
  /** Category history entries, oldest first. */
  categories: { since: string; categoryId: string }[];
  /** Positions, one per year, oldest first. */
  positions: { year: number; position: "delantero" | "zaguero" }[];
};

/**
 * A player's category history (`player_categories`, keyed by date) and
 * positions (`player_positions`, keyed by year), as the admin edits them.
 * Unlike players, these rows can be deleted: nothing references them. Each
 * method answers `"not-found"` when the player does not exist, or when the
 * row it changes does not.
 */
export interface PlayerHistoryRepository {
  /** The player's history and positions, or `undefined` for no such player. */
  get(slug: string): Promise<PlayerHistory | undefined>;
  /** Adds an entry; `"duplicate"` when the player already has one that day. */
  addCategory(
    slug: string,
    entry: { since: string; categoryId: string }
  ): Promise<"added" | "duplicate" | "not-found">;
  /** Changes the entry `currentSince`: its date, its category or both. */
  updateCategory(
    slug: string,
    currentSince: string,
    entry: { since: string; categoryId: string }
  ): Promise<"updated" | "duplicate" | "not-found">;
  deleteCategory(slug: string, since: string): Promise<"deleted" | "not-found">;
  /** Adds a position; `"duplicate"` when that year already has one. */
  addPosition(
    slug: string,
    entry: { year: number; position: "delantero" | "zaguero" }
  ): Promise<"added" | "duplicate" | "not-found">;
  /** Changes the position of an existing year; the year never changes. */
  updatePosition(
    slug: string,
    entry: { year: number; position: "delantero" | "zaguero" }
  ): Promise<"updated" | "not-found">;
  deletePosition(slug: string, year: number): Promise<"deleted" | "not-found">;
}

/** Only finished tournaments listed in the archive registry; never the active one. */
export interface ArchivedTournamentRepository {
  list(): Promise<ArchiveRecord[]>;
}

/** Who may use the admin. The login authenticates; this authorizes. */
export interface AdminRepository {
  /** Whether the email is an admin. Case and surrounding spaces are ignored. */
  isAdmin(email: string): Promise<boolean>;
}
