import type { APIRoute } from "astro";

import { setPublicCache } from "@/server/public/cache";
import { isUnavailable, listPublicPlayers } from "@/server/public/pages";
import { serviceUnavailable } from "@/server/public/responses";
import { publicSources } from "@/server/public/sources";

// Rendered on demand from D1. The tournament diagnostics API no longer
// fetches this file: it reads D1 directly (src/server/torneo-diagnostico.ts).
export const prerender = false;

/**
 * The public player registry as JSON: the players listed on /jugadores, in
 * the domain `Player` shape. Players without a public profile are left out.
 */
export const GET: APIRoute = async () => {
  const players = await listPublicPlayers(await publicSources());
  if (isUnavailable(players)) return serviceUnavailable();
  const response = Response.json(players);
  setPublicCache(response.headers);
  return response;
};
