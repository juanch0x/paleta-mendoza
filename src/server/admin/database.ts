import {
  createD1CategoryRepository,
  createD1ClubAdminRepository,
  createD1PlayerAdminRepository,
  createD1PlayerHistoryRepository,
} from "../../data/repositories/d1";
import type {
  CategoryRepository,
  ClubAdminRepository,
  PlayerAdminRepository,
  PlayerHistoryRepository,
} from "../../data/repositories/types";

/**
 * The Worker's `DB` binding. Imported lazily, as in src/middleware.ts:
 * prerendering runs in Node, where `cloudflare:workers` does not exist.
 */
async function database(): Promise<D1Database> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB: D1Database }).DB;
}

/** The clubs repository on the Worker's `DB` binding. */
export async function clubAdminRepository(): Promise<ClubAdminRepository> {
  return createD1ClubAdminRepository(await database());
}

/** The players repository on the Worker's `DB` binding. */
export async function playerAdminRepository(): Promise<PlayerAdminRepository> {
  return createD1PlayerAdminRepository(await database());
}

/** Players' category history and positions on the Worker's `DB` binding. */
export async function playerHistoryRepository(): Promise<PlayerHistoryRepository> {
  return createD1PlayerHistoryRepository(await database());
}

/** The official categories on the Worker's `DB` binding. */
export async function categoryRepository(): Promise<CategoryRepository> {
  return createD1CategoryRepository(await database());
}
