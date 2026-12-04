# 02: Cloudflare setup: Worker and D1 databases

**What to build:** The Cloudflare resources exist so the agent can wire them in. This is done by the maintainer, since it needs a Cloudflare login.

1. Create a Worker with Workers Builds, connected to the GitHub repo, with production branch `feat/d1` and preview builds enabled for other branches.
2. Run `npx wrangler login`, then `npx wrangler d1 create paleta-mendoza-preview` and `npx wrangler d1 create paleta-mendoza`.
3. Hand the two database IDs to the agent so they go into `wrangler.jsonc`: production binds `paleta-mendoza`, and previews bind `paleta-mendoza-preview` (previews do not inherit bindings, so they must not share the production database).

**Blocked by:** 01

**Status:** ready-for-human

- [ ] The Worker deploys `feat/d1` and serves the site on its `workers.dev` URL
- [ ] A PR against `feat/d1` gets its own preview URL
- [ ] Both D1 databases exist and their IDs are recorded in `wrangler.jsonc`, with previews bound to the preview database
- [ ] The Pages project still deploys `main` as before

## Comments
