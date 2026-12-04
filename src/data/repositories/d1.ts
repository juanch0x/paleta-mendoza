import { asc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { clubs } from "../../db/schema.js";
import type { ClubRepository } from "./types.js";

/** Clubs backed by the D1 `clubs` table, read through the `DB` binding. */
export function createD1ClubRepository(database: D1Database): ClubRepository {
  const db = drizzle(database);

  return {
    async list() {
      return db.select().from(clubs).orderBy(asc(clubs.id));
    },
  };
}
