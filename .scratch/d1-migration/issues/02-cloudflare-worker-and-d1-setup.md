# 02: Cloudflare setup: Worker and D1 databases

**What to build:** The Cloudflare resources exist so the agent can wire them in. This is done by the maintainer, since it needs a Cloudflare login.

1. Create a Worker with Workers Builds, connected to the GitHub repo, with production branch `feat/d1` and preview builds enabled for other branches.
2. Run `npx wrangler login`, then `npx wrangler d1 create paleta-mendoza-preview` and `npx wrangler d1 create paleta-mendoza`.
3. Hand the two database IDs to the agent so they go into `wrangler.jsonc`: production binds `paleta-mendoza`, and previews bind `paleta-mendoza-preview` (previews do not inherit bindings, so they must not share the production database).

**Blocked by:** 01

**Status:** resolved

- [x] The Worker deploys `feat/d1` and serves the site on its `workers.dev` URL
- [x] A PR against `feat/d1` gets its own preview URL
- [x] Both D1 databases exist (binding them in `wrangler.jsonc` moves to issue 03)
- [x] The Pages project still deploys `main` as before (untouched)

## Comments

2026-12-04:
- Worker `paleta-mendoza` created with Workers Builds, production branch `feat/d1`, preview builds on, build variable `PNPM_VERSION=10.34.9` (Node comes from `.nvmrc`). It serves the site at https://paleta-mendoza.thejuasz.workers.dev/ (smoke-tested: pages, search, 301, 404, immutable `/_astro/` cache).
- D1 databases created (region ENAM, binding not added by Wrangler):
  - `paleta-mendoza-preview`: `c528b583-b2b9-48ef-a76e-c90fd68a199f`
  - `paleta-mendoza`: `caaf21a2-fab2-4bac-b11f-32cba2c2bd35`
- Moved to issue 03: binding both databases in `wrangler.jsonc` and proving that a PR preview gets its own URL bound to the preview database.
- Not copied from Pages on purpose: the Sheets secrets and `PUBLIC_*` variables (all replaced by D1). `PUBLIC_GOOGLE_SITE_VERIFICATION` is a cutover task, or replace it with a DNS TXT record in Search Console.
- 2026-12-04: PR previews verified in [PR #29](https://github.com/juanch0x/paleta-mendoza/pull/29): its Preview is served at https://feat-d1-clubs-table-paleta-mendoza.thejuasz.workers.dev with `DB` bound to `paleta-mendoza-preview`.
