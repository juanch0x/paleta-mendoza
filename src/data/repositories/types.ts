import type { ClubId } from "../clubs.js";
import type { ArchivedTournament } from "../../domain/archived-tournament.js";
import type { Player } from "../../domain/player.js";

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

/** Only finished tournaments listed in the archive registry; never the active one. */
export interface ArchivedTournamentRepository {
  list(): Promise<ArchiveRecord[]>;
}

/** Who may use the admin. The login authenticates; this authorizes. */
export interface AdminRepository {
  /** Whether the email is an admin. Case and surrounding spaces are ignored. */
  isAdmin(email: string): Promise<boolean>;
}
