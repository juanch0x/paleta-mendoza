import type { ActiveTournament } from "./active-tournament.js";
import type { ArchiveRecord } from "./repositories/types.js";

// The tournament data the `ActiveTournament` island renders, served by
// `/api/torneos/<slug>.json` and fetched by the browser. A finished
// tournament today; the live tournament (phase 4) can poll the same shape.
//
// The endpoint answers 200 with `{ parejas, partidos }`, or an error body
// with a stable machine code: 404 `{"error":"not-found"}` (unknown slug, or
// a tournament that is not finished) and 500 `{"error":"unavailable"}` (D1
// failed). Only the island's text is Spanish.

/** The endpoint path of a tournament's data. */
export function tournamentDataPath(slug: string): string {
  return `/api/torneos/${encodeURIComponent(slug)}.json`;
}

/** The endpoint body of a tournament: its pairs and resolved matches. */
export function tournamentDataOf(
  tournament: Pick<ArchiveRecord, "parejas" | "partidos">
): ActiveTournament {
  return {
    parejas: [...tournament.parejas],
    partidos: [...tournament.partidos],
  };
}

/** What a fetch of the endpoint gives the island. */
export type TournamentDataResult =
  | { kind: "ready"; tournament: ActiveTournament }
  /** 404: the tournament does not exist or is no longer finished. */
  | { kind: "gone" }
  /** The network, the server or the payload failed: worth a retry. */
  | { kind: "failed" };

type Fetcher = (url: string) => Promise<Response>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isPareja = (value: unknown) =>
  isObject(value) &&
  typeof value.id === "string" &&
  typeof value.nombre === "string" &&
  typeof value.categoria === "string";

const isParticipante = (value: unknown) =>
  isObject(value) &&
  ((value.tipo === "pareja" && isPareja(value.pareja)) ||
    (value.tipo === "label" && typeof value.label === "string"));

const isPartido = (value: unknown) =>
  isObject(value) &&
  typeof value.id === "string" &&
  typeof value.categoria === "string" &&
  typeof value.fase === "string" &&
  Array.isArray(value.sets) &&
  isParticipante(value.a) &&
  isParticipante(value.b);

/**
 * Whether a payload has the shape the island reads, element by element, so a
 * malformed answer is an error state instead of a crash while rendering.
 */
export function isTournamentData(value: unknown): value is ActiveTournament {
  return (
    isObject(value) &&
    Array.isArray(value.parejas) &&
    Array.isArray(value.partidos) &&
    value.parejas.every(isPareja) &&
    value.partidos.every(isPartido)
  );
}

/** Fetches a tournament's data. Never throws. */
export async function fetchTournamentData(
  url: string,
  fetcher: Fetcher = fetch
): Promise<TournamentDataResult> {
  try {
    const response = await fetcher(url);
    if (response.status === 404) return { kind: "gone" };
    if (!response.ok) return { kind: "failed" };
    const body: unknown = await response.json();
    return isTournamentData(body)
      ? { kind: "ready", tournament: body }
      : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}

/** The island's state while it loads a tournament. */
export type TournamentLoadState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "gone" }
  | { status: "ready"; tournament: ActiveTournament };

const stateOf = (result: TournamentDataResult): TournamentLoadState =>
  result.kind === "ready"
    ? { status: "ready", tournament: result.tournament }
    : { status: result.kind };

/**
 * Loads a tournament's data and reports each state to `onChange`. Only the
 * latest request reports its result: an answer that arrives after a newer
 * `load` (a retry) or after `dispose` (the island unmounted) is ignored.
 */
export function createTournamentLoader(
  src: string,
  onChange: (state: TournamentLoadState) => void,
  fetcher: Fetcher = fetch
) {
  let latest = 0;
  let disposed = false;
  return {
    load() {
      if (disposed) return;
      const request = ++latest;
      onChange({ status: "loading" });
      void fetchTournamentData(src, fetcher).then(result => {
        if (!disposed && request === latest) onChange(stateOf(result));
      });
    },
    dispose() {
      disposed = true;
    },
  };
}
