import { readdirSync, readFileSync } from "node:fs";
import { getPlatformProxy, type PlatformProxy } from "wrangler";

const migrationsDir = new URL("../../drizzle/", import.meta.url);

/** Applies every Drizzle migration in order, as `wrangler d1 migrations apply` does. */
export async function applyMigrations(db: D1Database) {
  const files = readdirSync(migrationsDir)
    .filter(file => file.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const sql = readFileSync(new URL(file, migrationsDir), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      if (statement.trim()) await db.prepare(statement).run();
    }
  }
}

/**
 * An in-memory local D1 (Miniflare) with every migration applied. Remote
 * bindings are off, so tests can never reach the preview or production
 * database. Call `dispose()` when done.
 */
export async function createMigratedLocalD1(): Promise<
  PlatformProxy<{ DB: D1Database }>
> {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    persist: false,
    remoteBindings: false,
  });
  await applyMigrations(proxy.env.DB);
  return proxy;
}
