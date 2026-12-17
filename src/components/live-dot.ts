import {
  fetchLiveTournament,
  tournamentPagePath,
  type LiveTournament,
} from "@/data/live-tournament";

// The header's live dot (issue 28), shown by the browser from the database:
// the header renders its marks with the `hidden` attribute, and this script
// shows them when a federation tournament is in progress. Static pages stay
// static, and starting or finishing a tournament needs no redeploy.

/** The phone shortcut to the tournament in progress, next to the menu. */
export const LIVE_LINK_SELECTOR = "[data-live-tournament-link]";
/** The dot next to "Torneos" in the menu. */
export const LIVE_DOT_SELECTOR = "[data-live-tournament-dot]";

/**
 * Shows the live marks and points the shortcut at the tournament in
 * progress, or hides them all when there is none.
 */
export function showLiveTournament(
  root: Document | HTMLElement,
  tournament: LiveTournament | null
): void {
  for (const dot of root.querySelectorAll<HTMLElement>(LIVE_DOT_SELECTOR)) {
    dot.hidden = !tournament;
  }
  for (const link of root.querySelectorAll<HTMLAnchorElement>(
    LIVE_LINK_SELECTOR
  )) {
    link.hidden = !tournament;
    if (!tournament) continue;
    const label = `Ver torneo en curso: ${tournament.nombre}`;
    link.href = tournamentPagePath(tournament.slug);
    link.setAttribute("aria-label", label);
    link.title = label;
  }
}

/** The last answer, so a view transition does not blink the dot off. */
let last: LiveTournament | null = null;

/**
 * Shows the last known answer at once, then asks for the tournament in
 * progress (one request) and shows that.
 */
export async function loadLiveDot(
  root: Document | HTMLElement = document,
  fetcher?: (url: string) => Promise<Response>
): Promise<void> {
  showLiveTournament(root, last);
  last = await fetchLiveTournament(fetcher);
  showLiveTournament(root, last);
}
