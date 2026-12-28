import type {
  ClubRepository,
  EventoAdminRepository,
  MatchAdminRepository,
  PairAdminRepository,
  TournamentLifecycle,
} from "../../data/repositories/types";
import type { EventoPageOptions } from "./eventos";
import {
  eventoAsTournament,
  eventosAllowed,
  eventoSettingsAllowed,
} from "./eventos";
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
import {
  finishTournamentPage,
  returnToDraftPage,
  startTournamentPage,
  type LifecyclePageOptions,
} from "./tournament-lifecycle";
import {
  tournamentLiveStatusPage,
  type LiveStatusPageOptions,
} from "./tournament-live-status";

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
// - `eventoLifecycleRoute`: start, finish and back to draft (issue 39),
//   the federation's handlers over the evento's table; admin only.
// - `eventoLiveStatusRoute`: the delay and the notice (issue 39), the
//   federation's handler over the evento's table, for both roles.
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

/**
 * The repositories of an evento's lifecycle and "Demora y aviso" pages: its
 * status changes and delay and notice writes, and its pairs and matches
 * for the counts and the finish checks.
 */
export type EventoStatusRepositories = {
  eventos: () => Promise<
    Pick<EventoAdminRepository, "get"> & TournamentLifecycle
  >;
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
  EventoStatusRepositories &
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
 * The options of an evento's lifecycle and "Demora y aviso" pages: the
 * evento read as a tournament record of kind `"evento"`, and its status
 * changes and delay and notice writes on the evento's table.
 */
async function eventoStatusOptions(
  context: RouteContext,
  panel: Panel,
  repositories: EventoStatusRepositories
): Promise<LifecyclePageOptions & LiveStatusPageOptions> {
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
      start: slug => eventos.start(slug),
      finish: slug => eventos.finish(slug),
      returnToDraft: slug => eventos.returnToDraft(slug),
      updateLiveStatus: evento => eventos.updateLiveStatus(evento),
      clearNotice: slug => eventos.clearNotice(slug),
    },
    pairs: await repositories.pairs(),
    matches: await repositories.matches(),
  };
}

/**
 * Runs an evento's start, finish or back-to-draft page (issue 39): the
 * federation's handler (issue 25), with the admin's gate first. Never
 * refused because another evento or a torneo is in progress.
 */
export function eventoLifecycleRoute<View>(
  context: RouteContext,
  handler: (options: LifecyclePageOptions) => Promise<PageResult<View>>,
  repositories: EventoStatusRepositories = workerRepositories
): Promise<RouteOutcome<View>> {
  return panelRoute(
    context,
    eventoSettingsAllowed,
    panel => eventoStatusOptions(context, panel, repositories),
    handler,
    "not-your-evento"
  );
}

/**
 * Runs an evento's "Demora y aviso" page (issue 39): the federation's
 * handler (issue 27), for the admin and the assigned operators, only while
 * the evento is in progress (the handler checks).
 */
export function eventoLiveStatusRoute<View>(
  context: RouteContext,
  handler: (options: LiveStatusPageOptions) => Promise<PageResult<View>>,
  repositories: EventoStatusRepositories = workerRepositories
): Promise<RouteOutcome<View>> {
  return panelRoute(
    context,
    eventosAllowed,
    panel => eventoStatusOptions(context, panel, repositories),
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

/** The handlers of the evento lifecycle pages (issue 39): the federation's. */
export const EVENTO_LIFECYCLE_ROUTE_HANDLERS = {
  "/admin/eventos/[slug]/empezar": startTournamentPage,
  "/admin/eventos/[slug]/terminar": finishTournamentPage,
  "/admin/eventos/[slug]/volver-a-borrador": returnToDraftPage,
} as const satisfies Record<
  string,
  (options: LifecyclePageOptions) => Promise<PageResult<unknown>>
>;

/** The handler of the evento "Demora y aviso" page (issue 39): the federation's. */
export const EVENTO_LIVE_STATUS_ROUTE_HANDLERS = {
  "/admin/eventos/[slug]/demora": tournamentLiveStatusPage,
} as const satisfies Record<
  string,
  (options: LiveStatusPageOptions) => Promise<PageResult<unknown>>
>;
