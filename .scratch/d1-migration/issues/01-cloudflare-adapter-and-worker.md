# 01: Cloudflare adapter and Worker config

**What to build:** The site can be built and served as a Cloudflare Worker with static assets, with no visible change. Add `@astrojs/cloudflare` and a `wrangler.jsonc` (server entrypoint, `ASSETS` binding pointing at the build output, `nodejs_compat`, preview URLs enabled). Every existing page stays prerendered. The Pages Function `functions/api/torneo-diagnostico.ts` and its test move to an Astro API route with the same behavior. The Pagefind step in the build keeps working.

Verify the current `@astrojs/cloudflare` and Wrangler docs (Context7) before implementing; the adapter's Workers setup changed in recent versions.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `@astrojs/cloudflare` is installed and configured; all existing pages are still prerendered
- [ ] `wrangler.jsonc` exists with the server entrypoint, `ASSETS` binding, `nodejs_compat` and preview URLs
- [ ] `/api/torneo-diagnostico` is an Astro API route with the same responses; its test passes
- [ ] The build output pages are identical to `main` (same file list and HTML, apart from adapter artifacts)
- [ ] Pagefind search still works on the built site
- [ ] `wrangler dev` serves the site locally
- [ ] The Pages project and its deploy of `main` are untouched

## Comments
