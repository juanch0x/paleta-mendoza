import type {
  ArchivedTournamentRepository,
  ArchiveRecord,
} from "../../data/repositories/types";
import { isUnavailable, type NotFound, type Unavailable } from "./pages";

/**
 * What the public tournament pages read: the finished tournaments. Pages pass
 * the D1 repository (see `./tournament-sources`); tests pass in-memory ones.
 * The repository returns only `finished` tournaments, newest first, so a
 * draft or a tournament in progress is not found.
 */
export type TournamentSources = {
  archives: ArchivedTournamentRepository;
};

/**
 * Reads the finished tournaments, or `unavailable` when the read fails. Only
 * the error's type is logged: its message can carry SQL or binding details.
 */
async function load(
  sources: TournamentSources
): Promise<ArchiveRecord[] | Unavailable> {
  try {
    return await sources.archives.list();
  } catch (error) {
    // eslint-disable-next-line no-console -- server log, read in Workers Logs
    console.error(
      `Tournament page data failed to load (${error instanceof Error ? error.name : "unknown error"}).`
    );
    return { kind: "unavailable" };
  }
}

/**
 * The tournaments listed on `/torneos`, newest first; unavailable when the
 * data cannot be read.
 */
export async function listFinishedTournaments(
  sources: TournamentSources
): Promise<ArchiveRecord[] | Unavailable> {
  return load(sources);
}

export type TournamentPage = { kind: "tournament"; tournament: ArchiveRecord };

/**
 * The tournament at `/torneos/<slug>`. Not found when no finished tournament
 * has that slug; unavailable when the data cannot be read.
 */
export async function resolveTournamentPage(
  sources: TournamentSources,
  slug: string | undefined
): Promise<TournamentPage | NotFound | Unavailable> {
  const tournaments = await load(sources);
  if (isUnavailable(tournaments)) return tournaments;
  const tournament = tournaments.find(candidate => candidate.slug === slug);
  if (!tournament) return { kind: "not-found" };
  return { kind: "tournament", tournament };
}

/**
 * Every on-demand tournament URL path, for the on-demand sitemap:
 * `/torneos/` and each finished tournament. Paths end in a slash, as the
 * pages are served. Unavailable when the data cannot be read.
 */
export async function listTournamentPaths(
  sources: TournamentSources
): Promise<string[] | Unavailable> {
  const tournaments = await load(sources);
  if (isUnavailable(tournaments)) return tournaments;
  return [
    "/torneos/",
    ...tournaments.map(tournament => `/torneos/${tournament.slug}/`),
  ];
}
