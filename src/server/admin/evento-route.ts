import type {
  ClubRepository,
  EventoAdminRecord,
  EventoAdminRepository,
  MatchAdminRepository,
  PairAdminRepository,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import type { EventoPageOptions } from "./eventos";
import { eventosAllowed, eventoSettingsAllowed } from "./eventos";
import {
  panelRoute,
  type RouteContext,
  type RouteOutcome,
} from "./tournament-route";
import type {
  OperatorDirectory,
  PageResult,
  Panel,
  PlayPageOptions,
} from "./tournaments";
import {
  tournamentOperatorsPage,
  type OperatorsPageOptions,
} from "./tournament-operators";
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
// the tournament pages' run (`panelRoute`), with its gate checked before
// any repository is made, and a 403 that sends an operator back to their
// eventos. Issue 38 opens the section to the assigned operators, so each
// route says which gate it takes:
//
// - `eventoRoute`: the admin's own screens (create, name and club,
//   categories and their scoring). An operator never gets past the gate.
// - `eventoViewRoute`: the Eventos list and an evento's screen, for both
//   roles; the handler decides what an operator sees.
// - `eventoPlayRoute`: the pairs, matches and results pages (issue 37),
//   the federation's handlers over the evento's own tables, for both roles.
// - `eventoOperatorsRoute`: the evento's operators (issue 38), the
//   federation's handler over the evento's assignments; admin only.
//
// A test holds every evento route to these helpers.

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

/** The repositories of an evento's operators page. */
export type EventoOperatorsRepositories = {
  eventos: () => Promise<
    Pick<EventoAdminRepository, "get" | "assignOperator" | "removeOperator">
  >;
  /** The operator accounts as the user who sent `request` may read them. */
  operators: (request: Request) => Promise<OperatorDirectory | undefined>;
};

/** The Worker's repositories, loaded only for a user who passed the gate. */
const workerRepositories: EventoRouteRepositories &
  EventoPlayRepositories &
  EventoOperatorsRepositories = {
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
  async operators(request) {
    const { operatorAccountsFor } = await import("./database");
    return operatorAccountsFor(request);
  },
};

/** An evento route's handler run behind `allowed`. */
function eventoPageRoute<View>(
  context: RouteContext,
  allowed: (panel: Panel) => boolean,
  handler: (options: EventoPageOptions) => Promise<PageResult<View>>,
  repositories: EventoRouteRepositories
): Promise<RouteOutcome<View>> {
  return panelRoute(
    context,
    allowed,
    async panel => ({
      panel,
      request: context.request,
      slug: context.params.slug,
      categoryId: context.params.category,
      eventos: await repositories.eventos(),
      clubs: await repositories.clubs(),
    }),
    handler,
    "not-your-evento"
  );
}

/** Runs one of the admin's own evento screens: never an operator's. */
export function eventoRoute<View>(
  context: RouteContext,
  handler: (options: EventoPageOptions) => Promise<PageResult<View>>,
  repositories: EventoRouteRepositories = workerRepositories
): Promise<RouteOutcome<View>> {
  return eventoPageRoute(context, eventoSettingsAllowed, handler, repositories);
}

/**
 * Runs the Eventos list or an evento's screen, for the admin and the
 * operators: the handler shows an operator only what is theirs.
 */
export function eventoViewRoute<View>(
  context: RouteContext,
  handler: (options: EventoPageOptions) => Promise<PageResult<View>>,
  repositories: EventoRouteRepositories = workerRepositories
): Promise<RouteOutcome<View>> {
  return eventoPageRoute(context, eventosAllowed, handler, repositories);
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
    "not-your-evento"
  );
}

/**
 * Runs an evento's operators page (issue 38): the federation's handler
 * (issue 26), with the admin's gate first, then the evento read as a
 * tournament record of kind `"evento"` and its assignments in
 * `unofficial_tournament_operators`.
 */
export function eventoOperatorsRoute<View>(
  context: RouteContext,
  handler: (options: OperatorsPageOptions) => Promise<PageResult<View>>,
  repositories: EventoOperatorsRepositories = workerRepositories
): Promise<RouteOutcome<View>> {
  return panelRoute(
    context,
    eventoSettingsAllowed,
    async panel => {
      const eventos = await repositories.eventos();
      return {
        panel,
        request: context.request,
        slug: context.params.slug,
        tournaments: {
          async get(slug: string) {
            const evento = await eventos.get(slug);
            return evento && eventoAsTournament(evento);
          },
          assignOperator: assignment => eventos.assignOperator(assignment),
          removeOperator: assignment => eventos.removeOperator(assignment),
        },
        // Lazily: only a GET and an assignment read the accounts.
        operators: () => repositories.operators(context.request),
      };
    },
    handler,
    "not-your-evento"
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

/** The handler of the evento operators page (issue 38): the federation's. */
export const EVENTO_OPERATORS_ROUTE_HANDLERS = {
  "/admin/eventos/[slug]/operadores": tournamentOperatorsPage,
} as const satisfies Record<
  string,
  (options: OperatorsPageOptions) => Promise<PageResult<unknown>>
>;
