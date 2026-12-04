import { clubs } from "../clubs.js";
import type { Club, ClubRepository } from "./types.js";

/** Every club in `src/data/clubs.ts`, in the shape of the D1 `clubs` table. */
export function listStaticClubs(): Club[] {
  return Object.entries(clubs)
    .map(([id, club]) => ({ id, name: club.name, logoPath: club.logo }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Clubs backed by the `src/data/clubs.ts` module, which public pages read. */
export const staticClubRepository: ClubRepository = {
  async list() {
    return listStaticClubs();
  },
};
