// Writes SQL that adds one admin to .wrangler/seed/admin.sql (gitignored), for
// `wrangler d1 execute --file`. The email is read from the ADMIN_EMAIL
// environment variable so it never lands in the repo. See the `db:admin:*`
// package scripts and the README.
//
//   ADMIN_EMAIL=someone@example.com pnpm db:admin:local
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { buildAdminSeedSql } from "../src/db/seed.js";

const outputPath = ".wrangler/seed/admin.sql";
const email = process.env.ADMIN_EMAIL ?? "";

if (!email.trim()) {
  process.stderr.write(
    "Set ADMIN_EMAIL, for example: ADMIN_EMAIL=someone@example.com pnpm db:admin:local\n"
  );
  process.exit(1);
}

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, buildAdminSeedSql(email));
process.stdout.write(`Wrote ${outputPath}\n`);
