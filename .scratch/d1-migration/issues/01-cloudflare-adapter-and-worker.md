# 01: Cloudflare adapter and Worker config

**What to build:** The site can be built and served as a Cloudflare Worker with static assets, with no visible change. Add `@astrojs/cloudflare` and a `wrangler.jsonc` (server entrypoint, `ASSETS` binding pointing at the build output, `nodejs_compat`, preview URLs enabled). Every existing page stays prerendered. The Pages Function `functions/api/torneo-diagnostico.ts` and its test move to an Astro API route with the same behavior. The Pagefind step in the build keeps working.

Verify the current `@astrojs/cloudflare` and Wrangler docs (Context7) before implementing; the adapter's Workers setup changed in recent versions.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] `@astrojs/cloudflare` is installed and configured; all existing pages are still prerendered
- [x] `wrangler.jsonc` exists with the server entrypoint, `ASSETS` binding, `nodejs_compat` and preview URLs
- [x] `/api/torneo-diagnostico` is an Astro API route with the same responses; its test passes
- [x] The build output pages are identical to `main` (same file list and HTML, apart from adapter artifacts)
- [x] Pagefind search still works on the built site
- [x] `wrangler dev` serves the site locally
- [x] The Pages project and its deploy of `main` are untouched

## Comments

- 2026-12-04: Implemented in [PR #28](https://github.com/juanch0x/paleta-mendoza/pull/28), which targets `feat/d1`. Build, `astro check`, lint and tests pass. All 312 HTML pages match `main` byte for byte. The one exception is the `/mundial/2026` redirect, which is now a 301 in `_redirects` instead of a meta-refresh page. `wrangler dev` was smoke-tested. The PR is waiting for human review and merge. Not verified: the authorized success path of `/api/torneo-diagnostico`, which needs real Sheets credentials.
- 2026-12-18 (resolved, PR #28, merged 2026-12-04): the adapter, `wrangler.jsonc` and `/api/torneo-diagnostico` route are in place. The `paleta-mendoza` Worker has built and served `feat/d1` from Workers Builds through phases 1–5, and the Pages project still deploys `main` untouched. The status had been left stale.
