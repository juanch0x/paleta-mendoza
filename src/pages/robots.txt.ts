import type { APIRoute } from "astro";

/** The sitemaps robots.txt lists, relative to the site. */
const SITEMAP_PATHS = [
  // Prerendered pages (@astrojs/sitemap).
  "sitemap-index.xml",
  // Player and statistics pages, rendered on demand from D1.
  "sitemap-jugadores.xml",
  // Tournament pages, rendered on demand from D1.
  "sitemap-torneos.xml",
  // Evento pages, rendered on demand from D1 (see sitemap-eventos.xml.ts).
  "sitemap-eventos.xml",
] as const;

const getRobotsTxt = (sitemapURLs: URL[]) => `
User-agent: *
Allow: /
Disallow: /api/

${sitemapURLs.map(url => `Sitemap: ${url.href}`).join("\n")}
`;

export const GET: APIRoute = ({ site }) =>
  new Response(getRobotsTxt(SITEMAP_PATHS.map(path => new URL(path, site))));
