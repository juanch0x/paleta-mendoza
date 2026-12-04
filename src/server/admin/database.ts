import { createD1ClubAdminRepository } from "../../data/repositories/d1";
import type { ClubAdminRepository } from "../../data/repositories/types";

/**
 * The clubs repository on the Worker's `DB` binding. Imported lazily, as in
 * src/middleware.ts: prerendering runs in Node, where `cloudflare:workers`
 * does not exist.
 */
export async function clubAdminRepository(): Promise<ClubAdminRepository> {
  const { env } = await import("cloudflare:workers");
  return createD1ClubAdminRepository((env as { DB: D1Database }).DB);
}
