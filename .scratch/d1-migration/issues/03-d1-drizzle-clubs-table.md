# 03: D1, Drizzle and the clubs table

**What to build:** The first table lives in D1, managed with Drizzle. Add the Drizzle schema for `clubs` (`id` slug PK, `name`, `logo_path`, as in the ADR), generate versioned migrations with `drizzle-kit generate`, and point Wrangler at them with `migrations_pattern`. Seed the four clubs from `src/data/clubs.ts`. Add a `ClubRepository` interface next to the existing ones in `src/data/repositories/types.ts`, with an adapter over `clubs.ts` and a D1 adapter, and a parity test that both return the same clubs. Local development uses D1 with `--local`.

Rules: never run `drizzle-kit push` against a remote database; review every generated SQL migration by hand; foreign keys use `ON DELETE RESTRICT`, never `CASCADE`.

`markClassName` in `clubs.ts` is presentation, not data: it stays in code, keyed by club slug, with a default for clubs that have none. Public pages keep reading `clubs.ts` in this tramo (see the spec's out of scope).

**Blocked by:** 01, 02

**Status:** resolved

- [x] Before adding any D1 binding, verify against current Cloudflare docs how Workers Builds non-production branch builds select bindings (top-level config, `previews` block, or `env`), and prove that preview builds bind to `paleta-mendoza-preview`, never to the production database
- [x] Drizzle schema for `clubs` and a generated, hand-reviewed migration
- [x] `wrangler.jsonc` finds the migrations through `migrations_pattern`
- [x] Migrations apply cleanly to local D1 and to the preview database
- [x] A seed loads the four clubs from `src/data/clubs.ts`
- [x] `ClubRepository` with a `clubs.ts` adapter and a D1 adapter
- [x] Parity test: both adapters return the same clubs
- [x] Every page that uses clubs still builds and renders the same

## Comments

- 2026-12-04: Implemented in [PR #29](https://github.com/juanch0x/paleta-mendoza/pull/29), which targets `feat/d1`. Waiting for human review and merge.
  - Bindings: `wrangler deploy` uses top-level `d1_databases` (`DB` → `paleta-mendoza`). `wrangler preview` (the Workers Builds preview command) uses only the `previews` block (`DB` → `paleta-mendoza-preview`); previews do not inherit top-level bindings, and Wrangler 4.171 refuses to run without a `previews` block. No Preview base config is set on the Worker.
  - Proof: the Worker Previews API lists both deployments of the PR's Preview (`b4f4bc68`, `39a0f35d`) with `DB` → `c528b583-b2b9-48ef-a76e-c90fd68a199f` (`paleta-mendoza-preview`). `wrangler deploy --dry-run` lists `env.DB (paleta-mendoza)`.
  - Gotcha: Wrangler prints `preview_database_id` in place of `database_id` in the deploy binding table, so it is not set; otherwise the production build log would show the preview ID.
  - Drizzle stays on stable 0.45 / kit 0.31 (flat `drizzle/NNNN_name.sql`, so `migrations_pattern` is `drizzle/*.sql`). When moving to Drizzle 1.0, which writes `drizzle/<name>/migration.sql`, change the pattern to `drizzle/*/migration.sql` in both Wrangler configs.
  - `0000_create_clubs.sql` and the seed were applied to local D1 and to `paleta-mendoza-preview` only. The seed is `ON CONFLICT (id) DO NOTHING`, so it never overwrites an admin edit.
  - Owner commands for production (not run):
    ```sh
    mkdir -p .wrangler/backups && npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d).sql
    npx wrangler d1 migrations list paleta-mendoza --remote
    npx wrangler d1 migrations apply paleta-mendoza --remote
    pnpm db:seed:sql
    npx wrangler d1 execute paleta-mendoza --remote --file .wrangler/seed/clubs.sql
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT id, name, logo_path FROM clubs ORDER BY id"
    ```
- 2026-12-04 (review fixes): Dashboard dependency: the Workers Builds non-production (Preview) command must stay `npx wrangler preview`. `npx wrangler versions upload` ignores the `previews` block and would bind the top-level production `DB` to every branch build. This is noted in `wrangler.jsonc` and the README. `src/tests/wrangler-d1-bindings.test.ts` checks that both config files point the preview binding at the same non-production database, and CI now runs `pnpm test`. `wrangler.preview-db.jsonc` is renamed to `paleta-mendoza-preview-db` so it can never target the real Worker; `db:migrate:preview` and `db:seed:preview` still reach `c528b583-…`.

2026-12-04: PR #29 merged. Production `paleta-mendoza` migrated by the owner's session: backup exported (empty DB), `0000_create_clubs.sql` applied, seed loaded; `SELECT` returns the 4 clubs.
