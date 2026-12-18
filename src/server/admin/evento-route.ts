import type {
  ClubRepository,
  EventoAdminRecord,
  EventoAdminRepository,
  MatchAdminRepository,
  PairAdminRepository,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import type { EventoPageOptions } from "./eventos";
import { eventosAllowed } from "./eventos";
import {
  panelRoute,
  type RouteContext,
  type RouteOutcome,
} from "./tournament-route";
import type { PageResult, PlayPageOptions } from "./tournaments";
import { matchResultPage } from "./match-result";
import {
  deleteMatchPage,
  editMatchPage,
  matchesPage,
  newMatchPage,
} from "./tournament-matches";
import {
  editPairPage,
  newPairPage,
  tournamentCategoryPage,
} from "./tournament-pairs";

// The one way an evento page (src/pages/admin/eventos/**) runs its handler:
// the tournament pages' run (`panelRoute`), with the Eventos section's gate
// (admin only until issue 38) checked before any repository is made. A
// test holds every evento route to this helper. The pairs, matches and
// results pages (issue 37) run the federation's handlers through
// `eventoPlayRoute`, over the evento's own tables.

/** How the repositories are made; tests pass their own. */
export type EventoRouteRepositories = {
  eventos: () => Promise<EventoAdminRepository>;
  clubs: () => Promise<Pick<ClubRepository, "list">>;
};

/** The repositories of an evento's pairs, matches and results pages. */
export type EventoPlayRepositories = {
  eventos: () => Promise<Pick<EventoAdminRepository, "get">>;
  pairs: () => Promise<PairAdminRepository>;
  matches: () => Promise<MatchAdminRepository>;
};

/** The Worker's repositories, loaded only for a user who passed the gate. */
const workerRepositories: EventoRouteRepositories & EventoPlayRepositories = {
  async eventos() {
    const { eventoAdminRepository } = await import("./database");
    return eventoAdminRepository();
  },
  async clubs() {
    const { clubAdminRepository } = await import("./database");
    return clubAdminRepository();
  },
  async pairs() {
    const { eventoPairAdminRepository } = await import("./database");
    return eventoPairAdminRepository();
  },
  async matches() {
    const { eventoMatchAdminRepository } = await import("./database");
    return eventoMatchAdminRepository();
  },
};

/** Runs an evento route's handler for the signed-in panel user. */
export function eventoRoute<View>(
  context: RouteContext,
  handler: (options: EventoPageOptions) => Promise<PageResult<View>>,
  repositories: EventoRouteRepositories = workerRepositories
): Promise<RouteOutcome<View>> {
  return panelRoute(
    context,
    eventosAllowed,
    async panel => ({
      panel,
      request: context.request,
      slug: context.params.slug,
      categoryId: context.params.category,
      eventos: await repositories.eventos(),
      clubs: await repositories.clubs(),
    }),
    handler,
    true
  );
}

/**
 * An evento as the shared pairs, matches and results handlers read it
 * (issue 37): a tournament record of kind `"evento"`, with no tournament
 * scoring and its categories' scorings by their text ids. It has no delay
 * or notice yet (issue 39).
 */
export function eventoAsTournament(
  evento: EventoAdminRecord
): TournamentAdminRecord {
  return {
    slug: evento.slug,
    name: evento.name,
    clubId: evento.clubId,
    clubName: evento.clubName,
    status: evento.status,
    scoring: undefined,
    hasResults: evento.hasResults,
    operatorIds: evento.operatorIds,
    delayMinutes: null,
    notice: null,
    noticeUpdatedAt: null,
    kind: "evento",
    categoryScorings: Object.fromEntries(
      evento.categories.map(category => [String(category.id), category.scoring])
    ),
  };
}

/**
 * Runs an evento's pairs, matches or results page (issue 37): the
 * federation's handler (issues 22 to 24), with the Eventos section's gate
 * first, then the evento read as a tournament record of kind `"evento"`
 * and the repositories of the evento tables.
 */
export function eventoPlayRoute<View>(
  context: RouteContext,
  handler: (options: PlayPageOptions) => Promise<PageResult<View>>,
  repositories: EventoPlayRepositories = workerRepositories
): Promise<RouteOutcome<View>> {
  return panelRoute(
    context,
    eventosAllowed,
    async panel => {
      const eventos = await repositories.eventos();
      return {
        panel,
        request: context.request,
        slug: context.params.slug,
        pairId: context.params.pair,
        categoryId: context.params.category,
        matchId: context.params.match,
        tournaments: {
          async get(slug: string) {
            const evento = await eventos.get(slug);
            return evento && eventoAsTournament(evento);
          },
        },
        pairs: await repositories.pairs(),
        matches: await repositories.matches(),
      };
    },
    handler,
    true
  );
}

/**
 * The handler of every evento pairs, matches and results page (issue 37):
 * the federation's own, by route. A test holds each page to it.
 */
export const EVENTO_PLAY_ROUTE_HANDLERS = {
  "/admin/eventos/[slug]/[category]": tournamentCategoryPage,
  "/admin/eventos/[slug]/parejas/nueva": newPairPage,
  "/admin/eventos/[slug]/parejas/[pair]": editPairPage,
  "/admin/eventos/[slug]/partidos": matchesPage,
  "/admin/eventos/[slug]/partidos/nuevo": newMatchPage,
  "/admin/eventos/[slug]/partidos/[match]": editMatchPage,
  "/admin/eventos/[slug]/partidos/[match]/borrar": deleteMatchPage,
  "/admin/eventos/[slug]/partidos/[match]/resultado": matchResultPage,
} as const satisfies Record<
  string,
  (options: PlayPageOptions) => Promise<PageResult<unknown>>
>;
