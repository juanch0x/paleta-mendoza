import type { LiveStatus } from "../domain/live-status.js";
import { withTimeout } from "./fetch-timeout.js";
import type { Pareja, PartidoResuelto } from "../domain/types.js";
import type { ArchiveRecord, EventoCategory } from "./repositories/types.js";

// The tournament data the `ActiveTournament` island renders, served by
// `/api/torneos/<slug>.json` and fetched by the browser: a finished
// tournament or the one in progress (issue 25), which the island polls
// (issue 28).
//
// The endpoint answers 200 with `{ parejas, partidos }` (and, while the
// tournament is in progress, `status`: its delay and notice, issue 27,
// each `null` when there is none), or an error body
// with a stable machine code: 404 `{"error":"not-found"}` (unknown slug, or
// a draft) and 500 `{"error":"unavailable"}` (D1
// failed). Only the island's text is Spanish.

/** The pairs and resolved matches the `ActiveTournament` island renders. */
export type ActiveTournament = {
  parejas: Pareja[];
  partidos: PartidoResuelto[];
};

/** The endpoint path of a tournament's data. */
export function tournamentDataPath(slug: string): string {
  return `/api/torneos/${encodeURIComponent(slug)}.json`;
}

/**
 * The endpoint path of an evento's data (issue 34): the same body as a
 * tournament's, plus its categories in display order with their scoring.
 */
export function eventoDataPath(slug: string): string {
  return `/api/eventos/${encodeURIComponent(slug)}.json`;
}

/**
 * The endpoint body: the pairs and resolved matches, and the delay and
 * notice of a tournament in progress. An evento's body also has
 * `categorias`: its categories in display order, each with its scoring.
 */
export type TournamentPayload = ActiveTournament & {
  status?: LiveStatus;
  categorias?: EventoCategory[];
};

/** The endpoint body of a tournament: its pairs and resolved matches. */
export function tournamentDataOf(
  tournament: Pick<ArchiveRecord, "parejas" | "partidos" | "liveStatus"> & {
    categorias?: readonly EventoCategory[];
  }
): TournamentPayload {
  return {
    parejas: [...tournament.parejas],
    partidos: [...tournament.partidos],
    ...(tournament.liveStatus && { status: { ...tournament.liveStatus } }),
    ...(tournament.categorias && {
      categorias: tournament.categorias.map(categoria => ({ ...categoria })),
    }),
  };
}

/** What a fetch of the endpoint gives the island. */
export type TournamentDataResult =
  | { kind: "ready"; tournament: TournamentPayload }
  /** 404: the tournament does not exist or is back in draft. */
  | { kind: "gone" }
  /** The network, the server or the payload failed: worth a retry. */
  | { kind: "failed" };

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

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

const isNullOr = (value: unknown, type: "number" | "string") =>
  value === null || typeof value === type;

const isLiveStatus = (value: unknown) =>
  isObject(value) &&
  isNullOr(value.delayMinutes, "number") &&
  isNullOr(value.notice, "string") &&
  isNullOr(value.noticeUpdatedAt, "string");

const isNumberList = (value: unknown) =>
  Array.isArray(value) && value.every(item => typeof item === "number");

const isCategoria = (value: unknown) =>
  isObject(value) &&
  typeof value.nombre === "string" &&
  (value.puntuacion === undefined ||
    (isObject(value.puntuacion) &&
      typeof value.puntuacion.mejorDe === "number" &&
      isNumberList(value.puntuacion.tantos)));

/**
 * Whether a payload has the shape the island reads, element by element, so a
 * malformed answer is an error state instead of a crash while rendering.
 */
export function isTournamentData(value: unknown): value is TournamentPayload {
  return (
    isObject(value) &&
    Array.isArray(value.parejas) &&
    Array.isArray(value.partidos) &&
    value.parejas.every(isPareja) &&
    value.partidos.every(isPartido) &&
    (value.status === undefined || isLiveStatus(value.status)) &&
    (value.categorias === undefined ||
      (Array.isArray(value.categorias) && value.categorias.every(isCategoria)))
  );
}

/**
 * Fetches a tournament's data. Never throws: past `FETCH_TIMEOUT_MS` the
 * request is a failure.
 */
export async function fetchTournamentData(
  url: string,
  fetcher: Fetcher = fetch
): Promise<TournamentDataResult> {
  try {
    // The fetch and its body together, with a time limit: a stalled
    // request is a failed one, so the polling goes on (`withTimeout`).
    const answer = await withTimeout(async signal => {
      const response = await fetcher(url, { signal });
      if (response.status === 404) return "gone" as const;
      if (!response.ok) return "failed" as const;
      return { body: (await response.json()) as unknown };
    });
    if (answer === "gone") return { kind: "gone" };
    if (answer === "failed") return { kind: "failed" };
    const { body } = answer;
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
  | { status: "ready"; tournament: TournamentPayload };

const stateOf = (result: TournamentDataResult): TournamentLoadState =>
  result.kind === "ready"
    ? { status: "ready", tournament: result.tournament }
    : { status: result.kind };

/**
 * Loads a tournament's data and reports each state to `onChange`. Only the
 * latest request reports its result: an answer that arrives after a newer
 * `load` (a retry) or after `dispose` (the island unmounted) is ignored.
 *
 * `refresh` is the polling of the tournament in progress (issue 28): it
 * shows no loading state, and a failed fetch reports nothing, so the data
 * on screen stays until the next try. A 404 still reports `gone` (the
 * tournament went back to draft), which stops the polling.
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
    /**
     * Resolves with the refresh's outcome (`ignored` when a newer request
     * or `dispose` overtook it), so the caller can count failures.
     */
    async refresh(): Promise<TournamentDataResult["kind"] | "ignored"> {
      if (disposed) return "ignored";
      const request = ++latest;
      const result = await fetchTournamentData(src, fetcher);
      if (disposed || request !== latest) return "ignored";
      if (result.kind !== "failed") onChange(stateOf(result));
      return result.kind;
    },
    dispose() {
      disposed = true;
    },
  };
}
