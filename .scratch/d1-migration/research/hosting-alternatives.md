# Hosting alternatives to Cloudflare Workers Free + D1 Free

Status: research, not a decision. All sources were read on **2026-12-10**. Every number below comes from the cited page as of that date. Free tiers change often, so re-check a source before acting on it.

## 1. Workload math (our numbers, not vendor numbers)

Per tournament day:

- **Public page views:** 100 visitors × 10 = **~1,000 SSR requests**. If every one were a stats page, that is about 1.6M D1 rows read.
- **Live polling (next phase):** 100 visitors polling for a 4-hour afternoon gives **48k requests at a 30 s interval, or 96k at 15 s**. This is an upper bound, since not everyone polls all afternoon.
- **Operators:** 3–5 operators × a few hundred = **~1,500 authenticated requests**. Each one reads the session from the DB.

The finding that matters: **on Cloudflare, a cached response still counts as a Worker request.** "Since Cloudflare Workers runs before the Cloudflare cache, the caching of a request still incurs costs" ([Workers pricing][cf-pricing]). The planned 15–30 s cache protects D1, but it does **not** protect the Free plan's 100,000 requests/day cap. Live polling alone can reach that cap.

## 2. Comparison table

| Option | Compute limits that matter | Sleep / pause | Card | Commercial use | Astro adapter | Nearest region to Mendoza |
|---|---|---|---|---|---|---|
| **CF Workers Free** (today) | 10 ms CPU/request; 100,000 req/day; 1 s startup [cf-limits] | Never sleeps. Error 1027 when the daily cap is hit [cf-limits] | No | Not restricted on pages read | `@astrojs/cloudflare` (official) [astro-adapters] | Edge PoPs, but D1 has **no South America location**: "not currently supported for South America" [d1-location] |
| **CF Workers Paid** ($5/mo min) | 30 s CPU/request by default, up to 5 min; 10M req/mo + 30M CPU-ms/mo included [cf-pricing][cf-limits] | Never sleeps | Yes | OK | `@astrojs/cloudflare` | Same as above |
| **Vercel Hobby** | 1M invocations/mo; **4 Active CPU-hrs/mo** (I/O wait not billed); 360 GB-hrs memory; 300 s max duration; 2 GB / 1 vCPU [vercel-hobby][vercel-fn-pricing][vercel-fn-limits] | Over-limit: the team is **paused (503), "doesn't resume on its own"** [vercel-fn-pricing] | No | **"personal or non-commercial use" only** [vercel-terms] | `@astrojs/vercel` (official) | `gru1` São Paulo; default `iad1`. Hobby runs one region, which can be changed [vercel-regions][vercel-fn-limits] |
| **Netlify Free** | 300 credits/mo, hard limit. Requests cost 2 credits/10k; compute 10 credits/GB-hr; **each production deploy costs 15 credits** [netlify-pricing] | When credits run out, "all of your web projects … are paused" [netlify-credits] | No ("never be charged") [netlify-plans] | Not stated | `@astrojs/netlify` (official) | `gru` exists, but changing the region is a Pro/Enterprise feature; the default is `cmh` Ohio. 60 s sync timeout [netlify-fn-config] |
| **Deno Deploy** | 1M req/mo, 10 h Active CPU [deno-pricing] | — | — | — | Guide exists | **Being sunset in April 2027** [deno-pricing][deno-sunset] |
| **Fly.io** | Smallest machine (shared-cpu-1x, 256 MB) costs $2.19/mo; volumes $0.15/GB-mo [fly-pricing] | You control auto-stop. A stopped machine bills only its rootfs | **Yes**: "$1 of credit with no credit card, and $5 of usage every month once you add a card" [fly-pricing] | Not stated | `@astrojs/node` in a container | `gru` São Paulo [fly-regions] |
| **Railway Free** | $5 usage/mo; 1 project, up to 3 services, each 1 vCPU / 0.5 GB RAM; volume 0.5 GB [railway-free] | "sleeps after 5 to 10 minutes without outbound traffic and wakes on the next request". **Stops** when the $5 runs out [railway-free] | No [railway-free]. The plans FAQ mentions a post-paid card requirement, which conflicts with this; verify [railway-plans] | Not stated | `@astrojs/node` | US only. On Free, "Railway picks the region" [railway-free][railway-regions] |
| **Render Free** | 750 instance-hrs/mo [render-free] | Spins down after **15 min** idle, ~1 min to spin up [render-free] | Not stated | Not stated | `@astrojs/node`. Astro's guide lists Render as static-only [astro-deploy] | No South America region [render-regions] |
| **Koyeb** | 1 free instance: 0.1 vCPU, 512 MB, no volumes [koyeb-instances] | Scales to zero after 1 h without traffic [koyeb-instances] | Card required "to prevent fraud and abuse" [koyeb-faq] | Not stated | `@astrojs/node`. No Astro guide [astro-deploy] | Free instance only in Frankfurt or Washington [koyeb-instances] |

### Databases

| DB (free) | Storage | Reads / compute | Pause on inactivity | Card | South America | Migration from D1 |
|---|---|---|---|---|---|---|
| **Cloudflare D1 Free** | 500 MB/db, 5 GB/account | **5M rows read/day**, 100k written/day. Resets 00:00 UTC; over the limit, "you will not be able to run queries" [d1-pricing][d1-limits] | No | No | No (see above) | — |
| **D1 on Workers Paid** | 10 GB/db | 25B rows read/mo, 50M written/mo included [d1-pricing] | No | Yes | No | None |
| **Turso Free** | 5 GB, 100 DBs | 500M rows read/mo, 10M written/mo [turso-pricing] | **Conflicting sources:** "archived after 10 days of inactivity for users on a free plan" [turso-archive] vs "No more cold starts … regardless of how long they've been inactive" (2025-03-19) [turso-dev-plan]. **Verify before relying on it.** | No [turso-pricing] | `aws-sa-east-1` São Paulo, announced 2026-10-01. Free-plan availability not stated [turso-regions] | **Smallest**: libSQL speaks SQLite, so the Drizzle schema stays sqlite and only the driver changes |
| **Neon Free** | 1 GB/project | 100 CU-hrs/project/mo; when exhausted, compute is suspended until the next period, and data is kept [neon-pricing] | Scales to zero after 5 min (cannot be turned off) and wakes on the next query [neon-pricing] | No [neon-pricing] | `aws-sa-east-1` [neon-regions] | Medium: sqlite → pg dialect in Drizzle, plus the Better Auth adapter provider |
| **Supabase Free** | 500 MB | Shared CPU / 500 MB RAM; 5 GB egress [supabase-pricing] | **"paused after 1 week of inactivity"** [supabase-pricing] | Not stated | `sa-east-1` listed; Free availability not stated [supabase-regions] | Medium. Serverless use needs the transaction pooler on port 6543 with prepared statements off; direct connections are IPv6-only on Free [supabase-connect] |
| **Render Postgres Free** | 1 GB | — | **Expires 30 days after creation** [render-free] | — | No | Medium |
| **Koyeb Postgres Free** | 1 GB | **5 compute-hours/month**; sleeps after 5 min [koyeb-db] | — | Yes | No | Medium |
| **SQLite on a volume** (Fly, Railway) | Volume size ($0.15/GB-mo on Fly; 0.5 GB on Railway Free) | Bounded only by the machine | Whatever the host does | Host's terms | Fly `gru` | **Smallest** (keep SQLite). You own backups, and there is a single writer machine |

## 3. Per-option verdict

- **CF Workers Paid ($5).** **Fits:** removes all three pain points (30 s default CPU, no daily request cap, D1 25B reads/mo) with zero migration. **Breaks on:** needs a card and $5/mo. Keeps the D1 lock-in, though Drizzle keeps that shallow. D1 still has no South America location.
- **CF Workers Free (stay).** **Fits:** off-days and today's traffic. **Breaks on:** live tournaments. Polling at 15 s approaches 100k req/day even with caching. Warm session reads (6–12 ms) and sign-in (18–23 ms) exceed 10 ms CPU, which Cloudflare tolerates only "infrequently" before terminating with error 1102 [cf-limits].
- **Vercel Hobby + Neon or Turso.** **Fits:** $0, no card, `gru1` next to `sa-east-1` DBs, and CDN-cached polling (Vercel lists cached function responses as supported [vercel-fn-limits]). Active CPU excludes DB wait. **Breaks on:** the non-commercial clause (sponsors or ads would breach it), and on overage the whole team pauses until support or a Pro upgrade.
- **Fly.io + SQLite on a volume (or Turso).** **Fits:** a plain Node container in `gru`, so it is the most vendor-neutral option. The ~$2.34/mo machine plus 1 GB volume is under the $5 monthly allowance. **Breaks on:** needs a card. Backups and the single machine are our problem.
- **Railway Free.** **Fits:** no card, SQLite on a 0.5 GB volume. **Breaks on:** sleeping after 5–10 min (wake time not stated), US-only regions, and services stop if $5 is exceeded.
- **Netlify Free.** **Breaks on:** 15 credits per production deploy (20 deploys use the whole month), a hard limit that pauses *all* projects, and region pinning that needs Pro.
- **Render Free.** **Breaks on:** ~1 min cold start after 15 min idle, free Postgres expiring at 30 days, and no South America region.
- **Koyeb.** **Breaks on:** card required, 0.1 vCPU, no volumes, US/EU only, and 5 h/mo of DB compute.
- **Deno Deploy.** **Breaks on:** being sunset in April 2027 ([deno-sunset], dated 2026-10-09).
- **Supabase Free.** **Breaks on:** pausing after 1 week of inactivity, which violates "must not pause between tournaments".

## 4. Recommendation (ranked)

1. **Cloudflare Workers Paid ($5/mo), keep D1.** No migration. The critical limit becomes 30 s CPU/request by default, replacing 10 ms, and the 100k/day request cap goes away [cf-limits][cf-pricing]. **Trigger:** before the first live tournament. Polling volume plus sign-in CPU makes the Free plan fail at exactly the moment it matters.
2. **Fly.io (`gru`) running `@astrojs/node` + SQLite on a volume, or Turso.** The decoupled path. Most important limit: a credit card is required, with $5/mo of usage covering a $2.19 machine [fly-pricing]. **Trigger:** when vendor independence outweighs managed simplicity, or if Cloudflare pricing or terms change. The Drizzle schema stays SQLite.
3. **Vercel Hobby (`gru1`) + Neon Free (`sa-east-1`).** The $0, no-card path. Most important limit: "personal or non-commercial use" only, and overage pauses the team indefinitely [vercel-terms][vercel-fn-pricing]. **Trigger:** a hard no-card constraint while the site stays strictly non-commercial. Costs a sqlite → pg Drizzle migration, and Neon wakes from scale-to-zero after 5 min idle.

Turso is the best DB companion for options 2 or 3 if its free-plan archiving after 10 days of inactivity is confirmed not to apply, or is handled. Until then, treat it as a risk for the long gaps between tournaments.

## Sources (all read 2026-12-10)

- [cf-limits]: https://developers.cloudflare.com/workers/platform/limits/
- [cf-pricing]: https://developers.cloudflare.com/workers/platform/pricing/
- [d1-pricing]: https://developers.cloudflare.com/d1/platform/pricing/
- [d1-limits]: https://developers.cloudflare.com/d1/platform/limits/
- [d1-location]: https://developers.cloudflare.com/d1/configuration/data-location/
- [vercel-hobby]: https://vercel.com/docs/plans/hobby
- [vercel-fn-pricing]: https://vercel.com/docs/functions/usage-and-pricing
- [vercel-fn-limits]: https://vercel.com/docs/functions/limitations
- [vercel-regions]: https://vercel.com/docs/regions
- [vercel-terms]: https://vercel.com/legal/terms (section 4, Hobby Plan)
- [netlify-pricing]: https://www.netlify.com/pricing/
- [netlify-plans]: https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/
- [netlify-credits]: https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/
- [netlify-fn-config]: https://docs.netlify.com/build/functions/configuration/
- [deno-pricing]: https://deno.com/deploy/pricing
- [deno-sunset]: https://deno.com/blog/cloudflare
- [fly-pricing]: https://docs.fly.io/about/pricing
- [fly-regions]: https://docs.fly.io/reference/regions/
- [railway-free]: https://docs.railway.com/reference/pricing/free-trial
- [railway-plans]: https://docs.railway.com/reference/pricing/plans
- [railway-regions]: https://docs.railway.com/reference/regions
- [render-free]: https://render.com/docs/free
- [render-regions]: https://render.com/docs/regions
- [koyeb-instances]: https://www.koyeb.com/docs/reference/instances
- [koyeb-faq]: https://www.koyeb.com/docs/faqs/pricing
- [koyeb-db]: https://www.koyeb.com/docs/databases
- [supabase-pricing]: https://supabase.com/pricing
- [supabase-regions]: https://supabase.com/docs/guides/platform/regions
- [supabase-connect]: https://supabase.com/docs/guides/database/connecting-to-postgres
- [neon-pricing]: https://neon.com/pricing
- [neon-regions]: https://neon.com/docs/introduction/regions
- [turso-pricing]: https://turso.tech/pricing
- [turso-archive]: https://docs.turso.tech/cli/group/unarchive
- [turso-dev-plan]: https://turso.tech/blog/turso-cloud-debuts-the-new-developer-plan
- [turso-regions]: https://turso.tech/blog/turso-cloud-new-regions
- [astro-adapters]: https://docs.astro.build/en/guides/on-demand-rendering/
- [astro-deploy]: https://docs.astro.build/en/guides/deploy/

## Open questions (not answerable from the pages read)

- Does Turso's 10-day free-plan archiving still apply, and does an archived DB wake on query or need `turso group unarchive`?
- Is the Supabase or Turso São Paulo region available on the Free plan?
- How long does a Railway Free service take to wake from sleep?
- Does the D1 Free 5M rows/day limit apply per account? The pricing page states plan-level daily limits but does not use the word "account" for reads.
