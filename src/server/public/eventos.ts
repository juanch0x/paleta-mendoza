import type { Unavailable } from "./pages";
import {
  listPublishedTournaments,
  type TournamentSources,
} from "./tournaments";

/** One evento as `/eventos` lists it. */
export type EventoListItem = {
  slug: string;
  href: string;
  nombre: string;
  hostClubName: string;
  clubLogo: string;
  inProgress: boolean;
  /**
   * The line above the name: "En curso", or the month of its first match.
   * `undefined` for a finished evento with no dated match, so the page
   * shows no empty line.
   */
  eyebrow: string | undefined;
  action: string;
};

/**
 * The eventos listed on `/eventos` (issue 35): the ones in progress first,
 * then the finished ones, newest first; never a draft, nor an unlisted
 * evento (issue 44: public by its link only). One query, through
 * the evento repository only. An empty list is the page's empty state;
 * unavailable when the data cannot be read.
 */
export async function listEventosPage(
  sources: TournamentSources
): Promise<EventoListItem[] | Unavailable> {
  const summaries = await listPublishedTournaments(sources);
  if (!Array.isArray(summaries)) return summaries;
  return summaries.map(summary => ({
    slug: summary.slug,
    href: `/eventos/${summary.slug}/`,
    nombre: summary.nombre,
    hostClubName: summary.hostClubName,
    clubLogo: summary.clubLogo,
    inProgress: summary.inProgress,
    eyebrow: summary.inProgress ? "En curso" : summary.fecha || undefined,
    action: summary.inProgress ? "Ver evento →" : "Ver resultados →",
  }));
}
