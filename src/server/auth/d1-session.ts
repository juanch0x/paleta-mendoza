import { drizzle } from "drizzle-orm/d1";

import { createSessionStore, type SessionStore } from "./session-store";

// The D1 adapter for the session read (./session-store.ts). Kept apart from
// ./d1.ts, which loads Better Auth: this one runs on every admin request.

/** The session store on a D1 binding (the Worker's `DB`, or a local D1 in tests). */
export function createD1SessionStore(database: D1Database): SessionStore {
  return createSessionStore(drizzle(database));
}
