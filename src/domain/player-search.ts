import type { Player } from "./player.js";
import { normalizePlayerName } from "./player-names.js";

/** Players whose official name contains the query, ignoring accents and case. */
export function filterPlayers<T extends Pick<Player, "nombreOficial">>(
  players: readonly T[],
  query: string
): T[] {
  const needle = normalizePlayerName(query);
  if (!needle) return [...players];
  return players.filter(player =>
    normalizePlayerName(player.nombreOficial).includes(needle)
  );
}

/** The filter value that matches players with nothing loaded ("Sin cargar"). */
export const NOT_LOADED = "sin-cargar";

/** The admin player list filters. `""` means every player. */
export type PlayerListFilters = {
  /** Part of the official name, as `filterPlayers` matches it. */
  query: string;
  /** A category id (such as `primera`), `NOT_LOADED`, or `""`. */
  categoryId: string;
  /** A position (`delantero`, `zaguero`), `NOT_LOADED`, or `""`. */
  posicion: string;
};

type ListedPlayer = Pick<Player, "nombreOficial"> & {
  /** The id of the category in effect today; undefined when none is loaded. */
  categoryId?: string;
  /** This year's position; undefined when none is loaded. */
  posicion?: string;
};

/** Whether a player's value passes one select filter. */
function matchesFilter(filter: string, value: string | undefined): boolean {
  if (filter === "") return true;
  if (filter === NOT_LOADED) return value === undefined;
  return value === filter;
}

/**
 * The players that match the name, the category and the position at once,
 * in their order. Runs in the browser on the admin list.
 */
export function filterPlayerList<T extends ListedPlayer>(
  players: readonly T[],
  filters: PlayerListFilters
): T[] {
  return filterPlayers(players, filters.query).filter(
    player =>
      matchesFilter(filters.categoryId, player.categoryId) &&
      matchesFilter(filters.posicion, player.posicion)
  );
}
