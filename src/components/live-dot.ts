import {
  fetchLiveTournament,
  liveTournamentOf,
  tournamentPagePath,
  type LiveTournament,
} from "@/data/live-tournament";

// The header's live dot (issue 28), shown by the browser from the database:
// the header renders its marks with the `hidden` attribute, and this script
// shows them when a federation tournament is in progress. Static pages stay
// static, and starting or finishing a tournament needs no redeploy.
//
// Each request is a Worker request (100k a day on the free plan), so a good
// answer is reused for a minute across the pages of the same tab
// (`sessionStorage`). A failed request keeps the last answer, and an older,
// slower answer never overwrites a newer one that was already shown.

/** The phone shortcut to the tournament in progress, next to the menu. */
export const LIVE_LINK_ATTRIBUTE = "data-live-tournament-link";
/** The dot next to "Torneos" in the menu. */
export const LIVE_DOT_ATTRIBUTE = "data-live-tournament-dot";

/** How long a good answer is reused without asking again. */
export const LIVE_DOT_REUSE_MS = 60_000;

/** The `sessionStorage` key of the last good answer. */
export const LIVE_DOT_STORAGE_KEY = "paleta:live-tournament";

type Stored = { at: number; tournament: LiveTournament | null };

type Options = {
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>;
  storage?: Storage | null;
  now?: () => number;
};

/**
 * Shows the live marks and points the shortcut at the tournament in
 * progress, or hides them all when there is none.
 */
export function showLiveTournament(
  root: Document | HTMLElement,
  tournament: LiveTournament | null
): void {
  for (const dot of root.querySelectorAll<HTMLElement>(
    `[${LIVE_DOT_ATTRIBUTE}]`
  )) {
    dot.hidden = !tournament;
  }
  for (const link of root.querySelectorAll<HTMLAnchorElement>(
    `[${LIVE_LINK_ATTRIBUTE}]`
  )) {
    link.hidden = !tournament;
    if (!tournament) continue;
    const label = `Ver torneo en curso: ${tournament.nombre}`;
    link.href = tournamentPagePath(tournament.slug);
    link.setAttribute("aria-label", label);
    link.title = label;
  }
}

/** The session storage, or `null` where the browser refuses it. */
function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * The stored answer, checked like the endpoint's (a stored `{}` must not
 * link to `/torneos/undefined/`), or `undefined`.
 */
function read(storage: Storage | null): Stored | undefined {
  try {
    const raw = storage?.getItem(LIVE_DOT_STORAGE_KEY);
    if (!raw) return undefined;
    const stored: unknown = JSON.parse(raw);
    if (typeof stored !== "object" || stored === null) return undefined;
    const { at, tournament } = stored as Record<string, unknown>;
    const checked = liveTournamentOf({ tournament });
    if (typeof at !== "number" || checked === undefined) return undefined;
    return { at, tournament: checked };
  } catch {
    return undefined;
  }
}

function write(storage: Storage | null, stored: Stored): void {
  try {
    storage?.setItem(LIVE_DOT_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Full or refused storage: the in-memory answer still works.
  }
}

/** The last good answer in this page, when storage is not available. */
let memory: Stored | undefined;
/** The number of the last request made. */
let latest = 0;
/** The number of the request whose answer is shown. */
let applied = 0;

/**
 * Shows the last good answer at once; asks the endpoint only when that
 * answer is older than a minute (or there is none, or its time is in the
 * future), and shows the new answer unless it failed or the answer of a
 * newer request is already shown.
 */
export async function loadLiveDot(
  root: Document | HTMLElement = document,
  { fetcher, storage = sessionStore(), now = () => Date.now() }: Options = {}
): Promise<void> {
  const last = read(storage) ?? memory;
  if (last) showLiveTournament(root, last.tournament);
  const age = last ? now() - last.at : Infinity;
  if (age >= 0 && age < LIVE_DOT_REUSE_MS) return;

  const request = ++latest;
  const result = await fetchLiveTournament(fetcher);
  if (result.kind === "failed" || request <= applied) return;
  applied = request;
  memory = { at: now(), tournament: result.tournament };
  write(storage, memory);
  showLiveTournament(root, result.tournament);
}

const initialized = new WeakSet<Document>();

/**
 * Shows the live dot on every page: the first load and each view transition
 * navigation (`astro:page-load`). Registers its listener once per document,
 * however often it is called.
 */
export function initLiveDot(doc: Document = document, options?: Options) {
  if (initialized.has(doc)) return;
  initialized.add(doc);
  doc.addEventListener("astro:page-load", () => void loadLiveDot(doc, options));
}

/** Forgets the in-memory answer and request count (tests only). */
export function resetLiveDotForTests() {
  memory = undefined;
  latest = 0;
  applied = 0;
}
