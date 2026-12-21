import type { APIRoute } from "astro";

// The Sheets pages under /torneo (the active tournament, its agenda, the PDF
// export and the diagnostics) were removed in phase 6 of the D1 migration.
// Every tournament now lives at /torneos/<slug>/, so old links land on the
// list. A config redirect cannot do this: Astro only maps a dynamic route to
// one with the same parameters. The rest parameter also matches /torneo.
export const prerender = false;

export const ALL: APIRoute = ({ redirect }) => redirect("/torneos/", 301);
