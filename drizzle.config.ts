import { defineConfig } from "drizzle-kit";

// Drizzle Kit only generates migrations here. There is deliberately no
// `driver` or `dbCredentials`: migrations reach D1 through Wrangler
// (`wrangler d1 migrations apply`), and `drizzle-kit push` cannot reach a
// remote database (see docs/adr/0001-replace-sheets-with-d1.md).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
