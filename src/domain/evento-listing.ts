import type { TournamentStatus } from "./tournament-admin";

// Who sees an evento (issue 44). A draft is never public. A public evento
// (in progress or finished) answers by its link; only a listed one shows in
// `/eventos` and the evento sitemap. An unlisted one (a cuadrangular) is
// public by link only, and its pages are marked `noindex`. Pure: both
// evento adapters (D1 and in memory) filter their lists with it.

/** What decides an evento's visibility. */
export type EventoListing = {
  status: TournamentStatus;
  /** The admin's "Mostrar en la lista de eventos" setting. */
  listed: boolean;
};

/** Whether the evento's page, agenda and JSON answer by link. */
export const isPublicEvento = ({ status }: Pick<EventoListing, "status">) =>
  status === "in_progress" || status === "finished";

/** Whether `/eventos` and the evento sitemap show the evento. */
export const isListedEvento = (evento: EventoListing): boolean =>
  isPublicEvento(evento) && evento.listed;

/**
 * The robots directive of an evento's pages and JSON: `"noindex"` for an
 * unlisted one, none for a listed one (or a federation tournament, which
 * has no `listed`). The pages put it in a `<meta name="robots">`, the JSON
 * in `X-Robots-Tag`.
 */
export const eventoRobots = (evento: {
  listed?: boolean;
}): "noindex" | undefined => (evento.listed === false ? "noindex" : undefined);

/** The admin list's mark on an evento that is not listed. */
export const UNLISTED_LABEL = "No aparece en la lista";
