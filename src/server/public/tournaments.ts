import type {
  ArchiveRecord,
  FinishedTournamentRepository,
  TournamentSummary,
} from "../../data/repositories/types";
import type { NotFound, Unavailable } from "./pages";

/**
 * What the public tournament pages read: the finished tournaments. Pages pass
 * the D1 repository (see `./tournament-sources`); tests pass in-memory ones.
 * The repository returns only `finished` tournaments, so a draft or a
 * tournament in progress is not found. Each page reads only what it shows:
 * the list reads summaries (no pairs or matches), a tournament page reads
 * that tournament only.
 */
export type TournamentSources = {
  tournaments: FinishedTournamentRepository;
};

const UNAVAILABLE: Unavailable = { kind: "unavailable" };

/**
 * Runs a read, or answers `unavailable` when it fails. Only the error's type
 * is logged: its message can carry SQL or binding details.
 */
async function read<T>(load: () => Promise<T>): Promise<T | Unavailable> {
  try {
    return await load();
  } catch (error) {
    // eslint-disable-next-line no-console -- server log, read in Workers Logs
    console.error(
      `Tournament page data failed to load (${error instanceof Error ? error.name : "unknown error"}).`
    );
    return UNAVAILABLE;
  }
}

const isUnavailable = (value: unknown): value is Unavailable =>
  value === UNAVAILABLE;

/**
 * The tournaments listed on `/torneos`, newest first; unavailable when the
 * data cannot be read.
 */
export async function listFinishedTournaments(
  sources: TournamentSources
): Promise<TournamentSummary[] | Unavailable> {
  return read(() => sources.tournaments.summaries());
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
  if (!slug) return { kind: "not-found" };
  const tournament = await read(() => sources.tournaments.get(slug));
  if (isUnavailable(tournament)) return tournament;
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
  const tournaments = await listFinishedTournaments(sources);
  if (isUnavailable(tournaments)) return tournaments;
  return [
    "/torneos/",
    ...tournaments.map(tournament => `/torneos/${tournament.slug}/`),
  ];
}
