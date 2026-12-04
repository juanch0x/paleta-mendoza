# 03: D1, Drizzle and the clubs table

**What to build:** The first table lives in D1, managed with Drizzle. Add the Drizzle schema for `clubs` (`id` slug PK, `name`, `logo_path`, as in the ADR), generate versioned migrations with `drizzle-kit generate`, and point Wrangler at them with `migrations_pattern`. Seed the four clubs from `src/data/clubs.ts`. Add a `ClubRepository` interface next to the existing ones in `src/data/repositories/types.ts`, with an adapter over `clubs.ts` and a D1 adapter, and a parity test that both return the same clubs. Local development uses D1 with `--local`.

Rules: never run `drizzle-kit push` against a remote database; review every generated SQL migration by hand; foreign keys use `ON DELETE RESTRICT`, never `CASCADE`.

`markClassName` in `clubs.ts` is presentation, not data: it stays in code, keyed by club slug, with a default for clubs that have none. Public pages keep reading `clubs.ts` in this tramo (see the spec's out of scope).

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] Before adding any D1 binding, verify against current Cloudflare docs how Workers Builds non-production branch builds select bindings (top-level config, `previews` block, or `env`), and prove that preview builds bind to `paleta-mendoza-preview`, never to the production database
- [ ] Drizzle schema for `clubs` and a generated, hand-reviewed migration
- [ ] `wrangler.jsonc` finds the migrations through `migrations_pattern`
- [ ] Migrations apply cleanly to local D1 and to the preview database
- [ ] A seed loads the four clubs from `src/data/clubs.ts`
- [ ] `ClubRepository` with a `clubs.ts` adapter and a D1 adapter
- [ ] Parity test: both adapters return the same clubs
- [ ] Every page that uses clubs still builds and renders the same

## Comments
