// Checks that a running Worker can replace the current public site: every URL
// the current site lists in its sitemap (plus `UNLISTED_PATHS`) still answers, and every canonical
// URL, sitemap entry and robots.txt line uses the public domain
// (`SITE.website`). It only sends GET requests, eight at a time.
//
// Usage:
//   1. Before the cutover, save the URLs of the current site (the domain
//      serves the Worker afterwards, so this can't be done later):
//        npx tsx scripts/check-cutover.ts capture https://paletamendoza.com.ar
//   2. Check the Worker, before the cutover on workers.dev and after it on
//      the public domain:
//        npx tsx scripts/check-cutover.ts check https://paleta-mendoza.thejuasz.workers.dev
//        npx tsx scripts/check-cutover.ts check https://paletamendoza.com.ar
//
// A redirect passes when its target answers 200, and is listed in the report.
// Each check requests about 300 pages, and most of them read D1: don't run it
// in a loop or on a match day (see the daily limits of the Free plan).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { SITE } from "../src/config";

const BASELINE = ".wrangler/cutover/urls.json";
/** Public URLs that no sitemap lists. */
const UNLISTED_PATHS = ["/tanteador/", "/rss.xml", "/og.png"];
const CONCURRENCY = 8;
const TIMEOUT_MS = 15_000;
const usage = "Usage: tsx scripts/check-cutover.ts capture|check <origin>";

const [command, originInput] = process.argv.slice(2);
if (!originInput || (command !== "capture" && command !== "check"))
  throw new Error(usage);
const origin = new URL(originInput).origin;
const publicOrigin = new URL(SITE.website).origin;

const get = (path: string) =>
  fetch(new URL(path, origin), {
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

async function getText(path: string): Promise<string> {
  const response = await get(path);
  if (response.status !== 200)
    throw new Error(`${origin}${path}: ${response.status}`);
  return response.text();
}

const pathOf = (url: string) => new URL(url).pathname;
const locs = (xml: string) =>
  [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);

/** Every URL in the sitemaps robots.txt lists, read from `origin`. */
async function readSitemaps() {
  const robots = await getText("/robots.txt");
  const sitemaps = [...robots.matchAll(/^Sitemap:\s*(\S+)/gm)].map(m => m[1]);
  if (!sitemaps.length) throw new Error("robots.txt lists no sitemap");
  const pages: string[] = [];
  // An index adds its own sitemaps to the list while it is being read.
  for (const sitemap of sitemaps) {
    const xml = await getText(pathOf(sitemap));
    (xml.includes("<sitemapindex") ? sitemaps : pages).push(...locs(xml));
  }
  if (!pages.length) throw new Error("The sitemaps list no page");
  return { sitemaps, pages };
}

async function capture() {
  // After the cutover this would replace the old site's URLs with the Worker's.
  if (existsSync(BASELINE))
    throw new Error(`${BASELINE} already exists. Delete it to capture again.`);
  const { pages } = await readSitemaps();
  const paths = [...new Set([...pages.map(pathOf), ...UNLISTED_PATHS])].sort();
  mkdirSync(dirname(BASELINE), { recursive: true });
  writeFileSync(BASELINE, `${JSON.stringify(paths, null, 2)}\n`);
  report(`${paths.length} URLs of ${origin} saved in ${BASELINE}.`);
}

async function check() {
  const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as string[];
  const { sitemaps, pages } = await readSitemaps();
  const failures = [...sitemaps, ...pages]
    .filter(url => new URL(url).origin !== publicOrigin)
    .map(url => `${url}: listed outside ${publicOrigin}`);
  const redirects: string[] = [];

  async function checkPage(path: string) {
    const response = await get(path);
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      const target = new URL(location, new URL(path, origin));
      const answer =
        target.origin === origin ? (await get(target.pathname)).status : 0;
      if (answer === 200)
        redirects.push(`${path} -> ${response.status} ${target.pathname}`);
      else failures.push(`${path}: redirects to ${target.href} (${answer})`);
      return;
    }
    if (response.status !== 200) {
      failures.push(`${path}: ${response.status}`);
      return;
    }
    if (!response.headers.get("content-type")?.includes("text/html")) return;
    const html = await response.text();
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    if (!canonical) {
      // The tanteador is a standalone page without one.
      if (!UNLISTED_PATHS.includes(path))
        failures.push(`${path}: no canonical URL`);
    } else if (new URL(canonical).origin !== publicOrigin)
      failures.push(`${path}: canonical ${canonical}`);
  }

  const paths = [...new Set([...baseline, ...pages.map(pathOf)])];
  const queue = [...paths];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        try {
          await checkPage(path);
        } catch (error) {
          failures.push(`${path}: ${String(error)}`);
        }
      }
    })
  );

  if (redirects.length) report(`Redirects:\n${redirects.sort().join("\n")}`);
  if (failures.length) {
    report(`Failures:\n${failures.sort().join("\n")}`);
    process.exitCode = 1;
  }
  report(
    `${paths.length} URLs checked on ${origin}: ${redirects.length} redirects, ${failures.length} failures.`
  );
}

function report(message: string) {
  process.stdout.write(`${message}\n`);
}

await (command === "capture" ? capture() : check());
