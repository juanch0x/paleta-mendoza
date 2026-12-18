import type {
  ClubRepository,
  EventoAdminRepository,
} from "../../data/repositories/types";
import type { EventoPageOptions } from "./eventos";
import { eventosAllowed } from "./eventos";
import {
  panelRoute,
  type RouteContext,
  type RouteOutcome,
} from "./tournament-route";
import type { PageResult } from "./tournaments";

// The one way an evento page (src/pages/admin/eventos/**) runs its handler:
// the tournament pages' run (`panelRoute`), with the Eventos section's gate
// (admin only until issue 38) checked before any repository is made. A
// test holds every evento route to this helper.

/** How the repositories are made; tests pass their own. */
export type EventoRouteRepositories = {
  eventos: () => Promise<EventoAdminRepository>;
  clubs: () => Promise<Pick<ClubRepository, "list">>;
};

/** The Worker's repositories, loaded only for a user who passed the gate. */
const workerRepositories: EventoRouteRepositories = {
  async eventos() {
    const { eventoAdminRepository } = await import("./database");
    return eventoAdminRepository();
  },
  async clubs() {
    const { clubAdminRepository } = await import("./database");
    return clubAdminRepository();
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
