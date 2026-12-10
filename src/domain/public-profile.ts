import type { Player } from "./player.js";

/**
 * What the public profile rule needs from a federation tournament: the
 * players of its pairs.
 */
type FederationTournament = {
  parejas: readonly { jugadores: readonly string[] }[];
};

/**
 * Whether `player` has a public profile (ADR 0001): they have an official
 * category entry, or they played in a federation tournament. Anyone else,
 * such as a player loaded only for unofficial events (often a minor), gets
 * no profile and is not listed.
 */
export function hasPublicProfile(
  player: Player,
  tournaments: readonly FederationTournament[]
): boolean {
  if (player.categorias?.length) return true;
  return tournaments.some(tournament =>
    tournament.parejas.some(pareja => pareja.jugadores.includes(player.id))
  );
}

/** The players with a public profile, in the order given. */
export function publicPlayers<P extends Player>(
  players: readonly P[],
  tournaments: readonly FederationTournament[]
): P[] {
  return publicPlayersAmong(
    players,
    new Set(
      tournaments.flatMap(tournament =>
        tournament.parejas.flatMap(pareja => pareja.jugadores)
      )
    )
  );
}

/**
 * `publicPlayers`, given only the slugs of the players who played a
 * federation tournament, in the order given.
 */
export function publicPlayersAmong<P extends Player>(
  players: readonly P[],
  played: ReadonlySet<string>
): P[] {
  return players.filter(
    player => !!player.categorias?.length || played.has(player.id)
  );
}
