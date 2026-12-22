import type { APIRoute } from "astro";

import { setPublicCache } from "@/server/public/cache";
import { eventoSources } from "@/server/public/evento-sources";
import { buildSitemapXml, isUnavailable } from "@/server/public/pages";
import { serviceUnavailable } from "@/server/public/responses";
import { listTournamentPaths } from "@/server/public/tournaments";

// The evento pages (rendered on demand from D1), read from the evento
// repository: `/eventos/` and every listed public evento, never a draft nor
// an unlisted one (issue 44: public by link only, marked noindex). Kept apart
// from sitemap-torneos.xml, so eventos stay out of the federation sitemap.
// Evento pages show players' names, minors among them: to stop indexing
// them, delete this file and its line in robots.txt.ts, and mark the evento
// pages `noindex`.
export const prerender = false;

export const GET: APIRoute = async ({ site, url }) => {
  const paths = await listTournamentPaths(await eventoSources(), "/eventos/");
  if (isUnavailable(paths)) return serviceUnavailable();
  const response = new Response(buildSitemapXml(paths, site ?? url), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
  setPublicCache(response.headers);
  return response;
};
