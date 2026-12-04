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

export interface PlayerRepository {
  list(): Promise<Player[]>;
}

/** Only finished tournaments listed in the archive registry; never the active one. */
export interface ArchivedTournamentRepository {
  list(): Promise<ArchiveRecord[]>;
}

/** Who may use the admin. Cloudflare Access authenticates; this authorizes. */
export interface AdminRepository {
  /** Whether the email is an admin. Case and surrounding spaces are ignored. */
  isAdmin(email: string): Promise<boolean>;
}
