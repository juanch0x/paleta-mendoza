import type { APIRoute } from "astro";

import { STATISTICS_PAGE_PUBLISHED } from "@/config";
import { setPublicCache } from "@/server/public/cache";
import {
  buildSitemapXml,
  isUnavailable,
  listOnDemandPaths,
} from "@/server/public/pages";
import { serviceUnavailable } from "@/server/public/responses";
import { publicSources } from "@/server/public/sources";

// @astrojs/sitemap only lists prerendered pages, so the player and statistics
// pages (rendered on demand from D1) are listed here instead, read from D1.
// robots.txt lists this sitemap next to the static sitemap-index.xml.
export const prerender = false;

export const GET: APIRoute = async ({ site, url }) => {
  const paths = await listOnDemandPaths(await publicSources(), {
    statisticsPublished: STATISTICS_PAGE_PUBLISHED,
  });
  if (isUnavailable(paths)) return serviceUnavailable();
  const response = new Response(buildSitemapXml(paths, site ?? url), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
  setPublicCache(response.headers);
  return response;
};
