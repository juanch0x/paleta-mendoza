import type {
  ArchiveRecord,
  PublishedTournamentRepository,
  TournamentSummary,
} from "../../data/repositories/types";
import type { NotFound, Unavailable } from "./pages";

/**
 * What the public tournament pages read: the finished tournaments and the
 * one in progress (issue 25). Pages pass the D1 repository (see
 * `./tournament-sources`); tests pass in-memory ones. The repository never
 * returns a draft, so a draft is not found. Each page reads only what it shows:
 * the list reads summaries (no pairs or matches), a tournament page reads
 * that tournament only. The evento pages (issue 34) read the same way from
 * the evento repository, whose records carry their categories and whose
 * summaries say whether the evento is listed (issue 44).
 */
export type TournamentSources<
  T extends ArchiveRecord = ArchiveRecord,
  S extends TournamentSummary = TournamentSummary,
> = {
  tournaments: Omit<PublishedTournamentRepository, "get" | "summary"> & {
    summary(slug: string): Promise<S | undefined>;
    get(slug: string): Promise<T | undefined>;
  };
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
export async function listPublishedTournaments(
  sources: TournamentSources
): Promise<TournamentSummary[] | Unavailable> {
  return read(() => sources.tournaments.summaries());
}

export type TournamentShell<S extends TournamentSummary = TournamentSummary> = {
  kind: "shell";
  summary: S;
};

/**
 * The server shell of `/torneos/<slug>`: the tournament's name and club, in
 * one query that returns no pair or match. The fixture is fetched by the browser from
 * `/api/torneos/<slug>.json`. Not found when no public tournament has that
 * slug; unavailable when the data cannot be read.
 */
export async function resolveTournamentShell<
  S extends TournamentSummary = TournamentSummary,
>(
  sources: TournamentSources<ArchiveRecord, S>,
  slug: string | undefined
): Promise<TournamentShell<S> | NotFound | Unavailable> {
  if (!slug) return { kind: "not-found" };
  const summary = await read(() => sources.tournaments.summary(slug));
  if (isUnavailable(summary)) return summary;
  if (!summary) return { kind: "not-found" };
  return { kind: "shell", summary };
}

export type TournamentData<T extends ArchiveRecord = ArchiveRecord> = {
  kind: "tournament";
  tournament: T;
};

/**
 * The whole tournament behind `/api/torneos/<slug>.json`. Not found when no
 * public tournament has that slug; unavailable when the data cannot be
 * read.
 */
export async function resolveTournamentData<
  T extends ArchiveRecord = ArchiveRecord,
>(
  sources: TournamentSources<T>,
  slug: string | undefined
): Promise<TournamentData<T> | NotFound | Unavailable> {
  if (!slug) return { kind: "not-found" };
  const tournament = await read(() => sources.tournaments.get(slug));
  if (isUnavailable(tournament)) return tournament;
  if (!tournament) return { kind: "not-found" };
  return { kind: "tournament", tournament };
}

/**
 * Every on-demand tournament URL path, for the on-demand sitemap: the index
 * (`/torneos/`, or `/eventos/` for the eventos) and each public tournament
 * under it. Paths end in a slash, as the pages are served. Unavailable when
 * the data cannot be read.
 */
export async function listTournamentPaths(
  sources: TournamentSources,
  index: "/torneos/" | "/eventos/" = "/torneos/"
): Promise<string[] | Unavailable> {
  const tournaments = await listPublishedTournaments(sources);
  if (isUnavailable(tournaments)) return tournaments;
  return [
    index,
    ...tournaments.map(tournament => `${index}${tournament.slug}/`),
  ];
}
