import type { APIRoute } from "astro";

import { setPublicCache } from "@/server/public/cache";
import { buildSitemapXml, isUnavailable } from "@/server/public/pages";
import { serviceUnavailable } from "@/server/public/responses";
import { tournamentSources } from "@/server/public/tournament-sources";
import { listTournamentPaths } from "@/server/public/tournaments";

// @astrojs/sitemap only lists prerendered pages, so the tournament pages
// (rendered on demand from D1) are listed here instead, read from D1.
// robots.txt lists this sitemap next to the static sitemap-index.xml.
export const prerender = false;

export const GET: APIRoute = async ({ site, url }) => {
  const paths = await listTournamentPaths(await tournamentSources());
  if (isUnavailable(paths)) return serviceUnavailable();
  const response = new Response(buildSitemapXml(paths, site ?? url), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
  setPublicCache(response.headers);
  return response;
};
