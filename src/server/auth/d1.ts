import { drizzle } from "drizzle-orm/d1";

import { createAuth, type CreateAuthOptions } from "./create-auth";

// The D1 adapter for the login: the only auth file that knows the database is
// D1. A move to Postgres replaces this file and the provider line in
// ./create-auth.ts.

/** The auth instance on a D1 binding (the Worker's `DB`, or a local D1 in tests). */
export function createD1Auth(
  database: D1Database,
  options: Omit<CreateAuthOptions, "database">
) {
  return createAuth({ ...options, database: drizzle(database) });
}
