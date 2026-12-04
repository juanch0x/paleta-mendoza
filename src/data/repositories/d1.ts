import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { normalizeEmail } from "../../db/email.js";
import { admins, clubs } from "../../db/schema.js";
import type { AdminRepository, ClubRepository } from "./types.js";

/** Clubs backed by the D1 `clubs` table, read through the `DB` binding. */
export function createD1ClubRepository(database: D1Database): ClubRepository {
  const db = drizzle(database);

  return {
    async list() {
      return db.select().from(clubs).orderBy(asc(clubs.id));
    },
  };
}

/** Admins backed by the D1 `admins` table, read through the `DB` binding. */
export function createD1AdminRepository(database: D1Database): AdminRepository {
  const db = drizzle(database);

  return {
    async isAdmin(email) {
      const normalized = normalizeEmail(email);
      if (!normalized) return false;
      const rows = await db
        .select({ email: admins.email })
        .from(admins)
        .where(eq(admins.email, normalized))
        .limit(1);
      return rows.length > 0;
    },
  };
}
