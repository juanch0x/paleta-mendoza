// Creates the admin account, or recovers it, and prints a one-time link to
// set its password (72 hours). The owner runs it in their own terminal:
//
//   pnpm auth:admin -- --target local --email someone@example.com
//   pnpm auth:admin -- --target preview --email someone@example.com --origin https://<preview>.workers.dev
//   pnpm auth:admin -- --target production --email someone@example.com
//
// - A new email gets an account with role `admin`, the name from `--name`
//   (or the email) and a random password nobody knows.
// - An existing email gets role `admin`, a new random password, all its
//   sessions ended and its older links cancelled.
//
// Either way it prints one link on the target's public origin. No password
// is ever printed, accepted or stored, and the link is printed once and never
// written to disk: it is a live credential, so never paste it in a commit, a
// log, an issue or a chat other than the WhatsApp message to the admin.
//
// How it reaches D1: Wrangler's `getPlatformProxy` gives it a `DB` binding
// and it runs the same login code as the Worker (src/server/auth/:
// `createAuth`, the PBKDF2 hasher, Better Auth's API).
// - local: the local D1 that `astro dev` and `pnpm db:migrate:local` use
//   (.wrangler/state/v3). Run the migrations first.
// - preview / production: a remote binding to `paleta-mendoza-preview` /
//   `paleta-mendoza` through the Wrangler login of whoever runs it. The
//   script writes a throwaway config with `remote: true` under .wrangler/tmp
//   (gitignored) and asks you to type the target name before writing.
//
// The script never signs a session cookie, so it does not need
// BETTER_AUTH_SECRET: it uses a random throwaway secret.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import { parse as parseJsonc } from "jsonc-parser";
import { getPlatformProxy } from "wrangler";

import { createOrRecoverAdmin, randomUnknownPassword } from "../src/server/auth/accounts";
import { createD1Auth } from "../src/server/auth/d1";
import { setPasswordLink } from "../src/server/auth/set-password-link";
import { normalizeEmail } from "../src/db/email";

const TARGETS = {
  local: { config: "wrangler.jsonc", origin: "http://localhost:4321" },
  preview: { config: "wrangler.preview-db.jsonc", origin: undefined },
  production: {
    config: "wrangler.jsonc",
    // Until cutover moves the custom domain to the Worker.
    origin: "https://paleta-mendoza.thejuasz.workers.dev",
  },
} as const;
type Target = keyof typeof TARGETS;

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

// `pnpm auth:admin -- --target …` passes the `--` separator through.
const argv = process.argv.slice(2);
const { values } = parseArgs({
  args: argv[0] === "--" ? argv.slice(1) : argv,
  options: {
    target: { type: "string" },
    email: { type: "string" },
    name: { type: "string" },
    origin: { type: "string" },
  },
  strict: true,
});

const usage =
  "Usage: pnpm auth:admin -- --target local|preview|production --email <email> [--name <name>] [--origin <url>]";
if (!values.target || !(values.target in TARGETS)) fail(usage);
const target = values.target as Target;
const email = normalizeEmail(values.email ?? "");
if (!email) fail(`Not a valid email address.\n${usage}`);

const originInput = values.origin ?? TARGETS[target].origin;
if (!originInput) {
  fail(
    "--origin is required for --target preview: the Preview URL the admin will open (every Preview shares the preview database)."
  );
}
let origin: string;
try {
  origin = new URL(originInput).origin;
} catch {
  fail(`Not a valid origin: ${originInput}`);
}
if (target !== "local" && !origin.startsWith("https://")) {
  fail("A remote target needs an https:// origin.");
}

type D1Binding = {
  binding: string;
  database_name: string;
  database_id: string;
};

/** A throwaway Wrangler config that binds the target database remotely. */
function remoteConfigFor(target: Exclude<Target, "local">): string {
  const source = parseJsonc(readFileSync(TARGETS[target].config, "utf8")) as {
    compatibility_date: string;
    d1_databases: D1Binding[];
  };
  const database = source.d1_databases.find(db => db.binding === "DB");
  if (!database) fail(`No DB binding in ${TARGETS[target].config}.`);
  const path = `.wrangler/tmp/auth-admin.${target}.jsonc`;
  mkdirSync(".wrangler/tmp", { recursive: true });
  writeFileSync(
    path,
    JSON.stringify(
      {
        name: `paleta-mendoza-auth-admin-${target}`,
        compatibility_date: source.compatibility_date ?? "2026-12-01",
        d1_databases: [
          {
            binding: "DB",
            database_name: database.database_name,
            database_id: database.database_id,
            remote: true,
          },
        ],
      },
      null,
      2
    )
  );
  return path;
}

async function confirmRemote(target: Exclude<Target, "local">) {
  // Without a terminal the prompt reads EOF and Node aborts on the unsettled
  // top-level await, which says nothing useful.
  if (!process.stdin.isTTY) {
    fail(
      `--target ${target} asks for a typed confirmation, so run it in an interactive terminal.`
    );
  }
  const readline = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  const answer = await readline.question(
    `This writes to the ${target} database (${TARGETS[target].config}) for ${email}. Type "${target}" to continue: `
  );
  readline.close();
  if (answer.trim() !== target) fail("Cancelled.");
}

if (target !== "local") await confirmRemote(target);

const proxy = await getPlatformProxy<{ DB: D1Database }>(
  target === "local"
    ? { configPath: TARGETS.local.config, remoteBindings: false }
    : { configPath: remoteConfigFor(target), remoteBindings: true }
);

try {
  const service = createD1Auth(proxy.env.DB, {
    secret: randomUnknownPassword(),
    origin,
  });
  const { status, token } = await createOrRecoverAdmin(service, {
    email,
    name: values.name,
  });
  process.stderr.write(
    status === "created"
      ? `Created the admin account for ${email}.\n`
      : `Recovered the admin account for ${email}: its password was replaced and its sessions ended.\n`
  );
  process.stderr.write(
    "Send this link to the admin. It works once, for 72 hours:\n"
  );
  process.stdout.write(`${setPasswordLink(origin, token)}\n`);
} catch (error) {
  // The message may hold SQL or data; print only its type.
  process.stderr.write(
    `Could not create or recover the admin (${error instanceof Error ? error.name : "unknown error"}). Are the migrations applied to the ${target} database?\n`
  );
  process.exitCode = 1;
} finally {
  await proxy.dispose();
}
