import { clubs } from "../clubs.js";
import type {
  Category,
  CategoryRepository,
  Club,
  ClubRepository,
} from "./types.js";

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

/**
 * The official categories as code, in the shape of the D1 `categories` table.
 * Keep it in step with the migrations that insert categories into `drizzle/`:
 * a new category needs a migration with its `INSERT` plus an entry here.
 * Player histories and archives that name a category missing here fail
 * validation.
 */
const STATIC_CATEGORIES: readonly Category[] = [
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "segunda", name: "Segunda", sortOrder: 20 },
  { id: "tercera", name: "Tercera", sortOrder: 30 },
  { id: "cuarta", name: "Cuarta", sortOrder: 40 },
];

/** Every official category, highest first (ordered by `sortOrder`). */
export function listStaticCategories(): Category[] {
  return STATIC_CATEGORIES.map(category => ({ ...category })).sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
}

/** Categories as code, for pages that are still prerendered. */
export const staticCategoryRepository: CategoryRepository = {
  async list() {
    return listStaticCategories();
  },
};
