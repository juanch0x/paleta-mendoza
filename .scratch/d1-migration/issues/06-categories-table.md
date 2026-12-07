# 06: Categories table

**What to build:** The official categories live in D1, so their order comes from data instead of code. Add the Drizzle schema for `categories` as in the ADR: `id` (slug PK), `name` NOT NULL UNIQUE, `sort_order` INTEGER NOT NULL UNIQUE. A lower `sort_order` is a higher category. Generate the migration with `drizzle-kit generate` and review it by hand.

Categories are seeded by a migration, not by a seed script and not by an admin screen. They change rarely, at a year boundary, and every database (local, preview, production) must have them before any player row can reference them. Add a second, custom migration (`drizzle-kit generate --custom`) that inserts the four current categories with gaps, as the ADR says: `primera` / Primera 10, `segunda` / Segunda 20, `tercera` / Tercera 30, `cuarta` / Cuarta 40. A future category (Elite 0, Quinta 50) is one more migration with one `INSERT`; the order is never renumbered.

Add a `CategoryRepository` (`list()`, ordered by `sort_order`) in `src/data/repositories/types.ts`, with a static adapter (the four categories as code, replacing the role of `CATEGORY_ORDER` in `src/domain/categories.ts`) and a D1 adapter, plus a parity test like `clubs-parity.test.ts`. The static adapter exists so issue 07 can use the same `Category` shape while pages are still prerendered; issue 09 switches to the D1 adapter.

`name` must match the category text the archives use today (`"Primera"`, …), because archived pairs still store the category by name until the legacy tournaments are imported. `id` equals `categorySlug(name)`, so the public URLs under `/estadisticas/<categoria>` do not change.

No admin screen for categories in this tramo (see the spec). The ADR permission table gives categories to the admin; the screen is deferred until a category actually needs to change outside a migration.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [ ] Drizzle schema for `categories` with `name` and `sort_order` UNIQUE; generated, hand-reviewed migration
- [ ] A custom migration inserts the four categories with `sort_order` 10, 20, 30, 40
- [ ] Migrations apply cleanly to local D1 and to the preview database
- [ ] `CategoryRepository` with a static adapter and a D1 adapter, both ordered by `sort_order`
- [ ] Parity test: both adapters return the same categories
- [ ] Test: each category `id` equals `categorySlug(name)`
- [ ] Owner commands for production (backup, `migrations list`, `migrations apply`, a `SELECT` to check) are written in a comment here, not run by the agent

## Comments

- 2026-12-04: Implemented in [PR #34](https://github.com/juanch0x/paleta-mendoza/pull/34), which targets `feat/d1`. Waiting for human review and merge.
  - `drizzle/0002_create_categories.sql` (generated, reviewed: `CREATE TABLE` plus two `CREATE UNIQUE INDEX`, no FKs, no CASCADE) and `drizzle/0003_seed_categories.sql` (`--custom`, one `INSERT` of Primera 10 to Cuarta 40). The issue and the ADR agree; nothing deviated.
  - `CategoryRepository` in `src/data/repositories/types.ts`; `staticCategoryRepository` / `listStaticCategories()` in `static.ts`; `createD1CategoryRepository` in `d1.ts`. Both list by `sort_order`. Tests in `src/data/repositories/categories-parity.test.ts` (parity, `id === categorySlug(name)`, ordering by `sort_order`, UNIQUE `name` and `sort_order`).
  - `CATEGORY_ORDER` in `src/domain/categories.ts` is untouched: issue 07 removes it together with its callers.
  - Applied to local D1 and to `paleta-mendoza-preview` only; the preview `SELECT` returns the four rows.
  - Owner commands for production (not run):
    ```sh
    mkdir -p .wrangler/backups && npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d).sql
    npx wrangler d1 migrations list paleta-mendoza --remote
    npx wrangler d1 migrations apply paleta-mendoza --remote
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT id, name, sort_order FROM categories ORDER BY sort_order"
    ```

## Production migration (2026-12-05)

PR #34 merged into `feat/d1`. Production backup exported first, then `0002_create_categories` and `0003_seed_categories` applied to `paleta-mendoza`. Both `paleta-mendoza` and `paleta-mendoza-preview` return Primera 10, Segunda 20, Tercera 30, Cuarta 40.
