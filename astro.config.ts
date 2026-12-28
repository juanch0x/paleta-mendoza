import { defineConfig } from "astro/config";
import { unified } from "@astrojs/markdown-remark";
import tailwindcss from "@tailwindcss/vite";
import sitemap from "@astrojs/sitemap";
import react from "@astrojs/react";
import cloudflare from "@astrojs/cloudflare";
import remarkToc from "remark-toc";
import remarkCollapse from "remark-collapse";
import { SITE } from "./src/config";
import {
  adminRouteKind,
  isLoginRoute,
  isOperatorRoute,
} from "./src/server/access/admin-guard";

// Admin, operator and login pages never go in the sitemap (they are also
// `noindex`).
const isAdminPath = (pathname: string) =>
  adminRouteKind(pathname) !== undefined ||
  isOperatorRoute(pathname) ||
  isLoginRoute(pathname);

// https://astro.build/config
export default defineConfig({
  site: SITE.website,
  compressHTML: true,
  // No page uses Astro sessions. Without this, the adapter would bind a
  // SESSION KV namespace and Wrangler would provision it on deploy.
  session: false,
  // Pages stay prerendered (static output). The adapter only serves routes
  // that opt out with `export const prerender = false`, such as /api/*.
  adapter: cloudflare({
    // Optimize images with sharp at build time and serve them as static
    // assets, as the static build already does. Avoids an IMAGES binding.
    imageService: "compile",
    // Prerender in Node: the OG image endpoints use native modules
    // (@resvg/resvg-js, sharp) that do not run in workerd.
    prerenderEnvironment: "node",
  }),
  redirects: {
    "/mundial/2026": "/posts/comenzo-mundial-pelota-vasca-2026/",
    // erik-castro was a duplicate registry entry for Eric Castro (merged in
    // the D1 player import, issue 08). Keep old links working.
    "/jugadores/erik-castro": "/jugadores/eric-castro/",
  },
  integrations: [
    react(),
    sitemap({
      filter: page =>
        !isAdminPath(new URL(page).pathname) &&
        (SITE.showArchives || !page.endsWith("/archives")),
    }),
  ],
  markdown: {
    processor: unified({
      remarkPlugins: [
        remarkToc,
        [remarkCollapse, { test: "Table of contents" }],
      ],
    }),
    shikiConfig: {
      // For more themes, visit https://shiki.style/themes
      themes: { light: "min-light", dark: "night-owl" },
      wrap: true,
    },
  },
  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      exclude: ["@resvg/resvg-js"],
    },
  },
});
