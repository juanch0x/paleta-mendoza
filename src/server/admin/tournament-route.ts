import type {
  ClubRepository,
  MatchAdminRepository,
  PairAdminRepository,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import { adminRouteKind } from "../access/admin-guard";
import { can } from "../access/permissions";
import { refuseAdminRequest } from "../access/responses";
import type {
  OperatorDirectory,
  PageResult,
  Panel,
  TournamentPageOptions,
} from "./tournaments";

// The one way a tournament page (src/pages/admin/torneos/**) or endpoint
// (src/pages/api/admin/torneos/**) runs its handler. It refuses a user who
// may not act on tournaments at all before any repository exists, builds
// the repositories itself (a route never does), runs the handler, and turns
// `forbidden` (403: HTML for a page, JSON for an endpoint) and `redirect`
// (303) into the response the route must return as is. What is left for the
// route is a view to render, or a 404. A test holds every tournament route
// to this helper.

/** What the helper needs from `Astro` (a page) or the `APIContext` (an endpoint). */
export type RouteContext = {
  locals: { panel?: Panel };
  request: Request;
  params: Record<string, string | undefined>;
};

/** How the repositories are made; tests pass their own. */
export type RouteRepositories = {
  tournaments: () => Promise<TournamentAdminRepository>;
  clubs: () => Promise<Pick<ClubRepository, "list">>;
  pairs: () => Promise<PairAdminRepository>;
  matches: () => Promise<MatchAdminRepository>;
  /** The operator accounts as the user who sent `request` may read them. */
  operators: (request: Request) => Promise<OperatorDirectory | undefined>;
};

/** The Worker's repositories, loaded only for a user who passed the check. */
const workerRepositories: RouteRepositories = {
  async operators(request) {
    const { operatorAccountsFor } = await import("./database");
    return operatorAccountsFor(request);
  },
  async tournaments() {
    const { tournamentAdminRepository } = await import("./database");
    return tournamentAdminRepository();
  },
  async clubs() {
    const { clubAdminRepository } = await import("./database");
    return clubAdminRepository();
  },
  async pairs() {
    const { pairAdminRepository } = await import("./database");
    return pairAdminRepository();
  },
  async matches() {
    const { matchAdminRepository } = await import("./database");
    return matchAdminRepository();
  },
};

/**
 * Either the response the route returns as is (`response`), or the
 * handler's result the route renders (`result`: a view, or not found).
 */
export type RouteOutcome<View> =
  | { response: Response; result?: undefined }
  | {
      response?: undefined;
      result: Exclude<
        PageResult<View>,
        { kind: "forbidden" } | { kind: "redirect" }
      >;
    };

/**
 * What a panel route of one kind tells an operator it refuses: that the
 * tournament (`not-your-tournament`) or the evento (`not-your-evento`) is
 * not theirs, or the action is the admin's, with a way back to their list.
 */
export type OperatorRefusal = "not-your-tournament" | "not-your-evento";

/**
 * The 403. An operator is told the tournament is not theirs (or the action
 * is the admin's), with a way back to their list; anyone else, that the
 * section is the admin's.
 */
function forbidden(
  request: Request,
  panel: Panel | undefined,
  operatorRefusal: OperatorRefusal
): Response {
  const isApi = adminRouteKind(new URL(request.url).pathname) === "api";
  return refuseAdminRequest(
    { status: panel?.role === "operator" ? operatorRefusal : "admin-only" },
    isApi
  );
}

/**
 * The common run of a panel route of one kind (tournaments, eventos):
 * `allowed` refuses a user who may not use the section at all, before
 * `options` builds any repository; then the handler, and its `forbidden`
 * (403) and `redirect` (303) as the response the route returns as is.
 * `operatorRefusal`: what the 403 tells an operator (their tournaments,
 * or their eventos).
 */
export async function panelRoute<Options, View>(
  context: RouteContext,
  allowed: (panel: Panel) => boolean,
  options: (panel: Panel) => Promise<Options>,
  handler: (options: Options) => Promise<PageResult<View>>,
  operatorRefusal: OperatorRefusal = "not-your-tournament"
): Promise<RouteOutcome<View>> {
  const { panel } = context.locals;
  const refuse = () => forbidden(context.request, panel, operatorRefusal);
  if (!panel || !allowed(panel)) return { response: refuse() };
  const result = await handler(await options(panel));
  if (result.kind === "forbidden") return { response: refuse() };
  if (result.kind === "redirect") {
    return {
      response: new Response(null, {
        status: 303,
        headers: { Location: result.location },
      }),
    };
  }
  return { result };
}

/** Runs a tournament route's handler for the signed-in panel user. */
export async function tournamentRoute<View>(
  context: RouteContext,
  handler: (options: TournamentPageOptions) => Promise<PageResult<View>>,
  repositories: RouteRepositories = workerRepositories
): Promise<RouteOutcome<View>> {
  return panelRoute(
    context,
    // The least any tournament route needs; each handler checks its own action.
    panel => can(panel.user, { type: "view-tournament-list" }).allowed,
    async panel => ({
      panel,
      request: context.request,
      slug: context.params.slug,
      pairId: context.params.pair,
      categoryId: context.params.category,
      matchId: context.params.match,
      tournaments: await repositories.tournaments(),
      clubs: await repositories.clubs(),
      pairs: await repositories.pairs(),
      matches: await repositories.matches(),
      // Lazily: only the pages that show or change the assignment load it.
      operators: () => repositories.operators(context.request),
    }),
    handler
  );
}
