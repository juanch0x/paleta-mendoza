// Read only by the Better Auth CLI to generate the auth tables into
// src/db/schema.ts (`pnpm auth:schema`); the app builds its instance per
// request (src/server/auth/). The database and secret below are never used:
// `generate` only reads the options. Never run the CLI's `migrate`: auth
// tables reach D1 through `pnpm db:generate` and `wrangler d1 migrations
// apply`, like every other table.
import { createAuth } from "../src/server/auth/create-auth";

export const auth = createAuth({
  database: {},
  secret: "schema-generation-only-never-used-at-runtime",
  origin: "http://localhost:4321",
}).auth;
