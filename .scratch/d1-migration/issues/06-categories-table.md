# 06: Categories table

**What to build:** The official categories live in D1, so their order comes from data instead of code. Add the Drizzle schema for `categories` as in the ADR: `id` (slug PK), `name` NOT NULL UNIQUE, `sort_order` INTEGER NOT NULL UNIQUE. A lower `sort_order` is a higher category. Generate the migration with `drizzle-kit generate` and review it by hand.

Categories are seeded by a migration, not by a seed script and not by an admin screen. They change rarely, at a year boundary, and every database (local, preview, production) must have them before any player row can reference them. Add a second, custom migration (`drizzle-kit generate --custom`) that inserts the four current categories with gaps, as the ADR says: `primera` / Primera 10, `segunda` / Segunda 20, `tercera` / Tercera 30, `cuarta` / Cuarta 40. A future category (Elite 0, Quinta 50) is one more migration with one `INSERT`; the order is never renumbered.

Add a `CategoryRepository` (`list()`, ordered by `sort_order`) in `src/data/repositories/types.ts`, with a static adapter (the four categories as code, replacing the role of `CATEGORY_ORDER` in `src/domain/categories.ts`) and a D1 adapter, plus a parity test like `clubs-parity.test.ts`. The static adapter exists so issue 07 can use the same `Category` shape while pages are still prerendered; issue 09 switches to the D1 adapter.

`name` must match the category text the archives use today (`"Primera"`, …), because archived pairs still store the category by name until the legacy tournaments are imported. `id` equals `categorySlug(name)`, so the public URLs under `/estadisticas/<categoria>` do not change.

No admin screen for categories in this tramo (see the spec). The ADR permission table gives categories to the admin; the screen is deferred until a category actually needs to change outside a migration.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Drizzle schema for `categories` with `name` and `sort_order` UNIQUE; generated, hand-reviewed migration
- [ ] A custom migration inserts the four categories with `sort_order` 10, 20, 30, 40
- [ ] Migrations apply cleanly to local D1 and to the preview database
- [ ] `CategoryRepository` with a static adapter and a D1 adapter, both ordered by `sort_order`
- [ ] Parity test: both adapters return the same categories
- [ ] Test: each category `id` equals `categorySlug(name)`
- [ ] Owner commands for production (backup, `migrations list`, `migrations apply`, a `SELECT` to check) are written in a comment here, not run by the agent

## Comments
