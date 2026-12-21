import { useEffect, useRef, useState } from "react";

import {
  createTournamentLoader,
  type TournamentLoadState,
} from "@/data/tournament-data";
import { noticeTime } from "@/domain/live-status";
import ActiveTournament from "./ActiveTournament";
import { startLivePolling } from "./live-polling";
import TournamentAgenda from "./TournamentAgenda";
import TournamentStatusNotice from "./TournamentStatusNotice";
import type { TournamentViewIdentity } from "./TournamentViewHeader";

/**
 * An evento page (issue 34): the view, and the header identity its Sheets
 * page showed.
 */
export type EventoView = {
  view: "general" | "agenda";
  identity: TournamentViewIdentity;
};

type Props = {
  /** The tournament data endpoint, such as `/api/torneos/<slug>.json`. */
  src: string;
  /**
   * Set on an evento page (`/api/eventos/<slug>.json`): the island renders
   * the evento as its Sheets page did, with its header, the search and its
   * categories in their order, or its agenda. An evento in progress polls
   * like a tournament in progress (issue 39).
   */
  evento?: EventoView;
};

/**
 * Placeholder blocks that stand in for the fixture while it loads. Also the
 * server render of {@link TournamentFromEndpoint}, so the page is cheap to
 * render.
 */
export function TournamentSkeleton() {
  return (
    <div aria-busy="true" className="space-y-4">
      <span className="sr-only" role="status">
        Cargando torneo…
      </span>
      <div
        aria-hidden="true"
        className="bg-muted/60 h-10 w-2/3 animate-pulse rounded-lg motion-reduce:animate-none"
      />
      {[0, 1, 2, 3].map(block => (
        <div
          key={block}
          aria-hidden="true"
          className="bg-muted/40 h-24 animate-pulse rounded-xl motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

/** The fetch failed (network, server or payload): a message and a retry. */
export function TournamentLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="border-border rounded-xl border p-5">
      <p className="text-lg">
        No pudimos cargar el torneo. Revisá tu conexión y probá de nuevo.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="border-accent bg-background hover:bg-accent/5 mt-4 inline-flex min-h-12 cursor-pointer items-center rounded-full border-2 px-5 py-2 text-lg font-semibold transition"
      >
        Reintentar
      </button>
    </div>
  );
}

/**
 * The endpoint answered 404: the tournament is gone, so no retry. An evento
 * links home: eventos are not listed under `/torneos/`.
 */
export function TournamentGone({ evento = false }: { evento?: boolean }) {
  return (
    <div role="alert" className="border-border rounded-xl border p-5">
      <p className="text-lg">Este torneo ya no está disponible.</p>
      <a
        href={evento ? "/" : "/torneos/"}
        className="border-accent bg-background hover:bg-accent/5 mt-4 inline-flex min-h-12 items-center rounded-full border-2 px-5 py-2 text-lg font-semibold transition"
      >
        {evento ? "Ir al inicio" : "Ver torneos"}
      </a>
    </div>
  );
}

/** Consecutive failed refreshes before the page says its data is stale. */
const STALE_AFTER_FAILURES = 2;

/**
 * A small muted line: the refreshes are failing, and the data on screen is
 * from `loadedAt` (Argentina time).
 */
export function TournamentStaleNotice({ loadedAt }: { loadedAt: number }) {
  return (
    <p role="status" className="text-foreground/65 mb-4 text-sm">
      No pudimos actualizar. Mostramos los datos de las{" "}
      {noticeTime(new Date(loadedAt).toISOString())}.
    </p>
  );
}

/**
 * A tournament whose pairs and matches the browser fetches from `src`, then
 * renders with `ActiveTournament` as a finished tournament page always did.
 * The states and their order live in `createTournamentLoader`.
 *
 * While the tournament or evento is in progress (the payload has a
 * `status`), it refreshes every 120 seconds while the tab is visible
 * (issue 28; eventos, issue 39), so a
 * result loaded in the admin shows without a reload. A finished tournament
 * never polls, and neither does one that answered 404 (back to draft).
 * After two failed refreshes in a row it says the data is stale, until the
 * next refresh that works.
 */
export default function TournamentFromEndpoint({ src, evento }: Props) {
  const [state, setState] = useState<TournamentLoadState>({
    status: "loading",
  });
  const [loader, setLoader] =
    useState<ReturnType<typeof createTournamentLoader>>();
  const [loadedAt, setLoadedAt] = useState<number>();
  const [failures, setFailures] = useState(0);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const created = createTournamentLoader(src, next => {
      setState(next);
      if (next.status === "ready") {
        setLoadedAt(Date.now());
        setFailures(0);
      }
    });
    setLoader(created);
    created.load();
    return () => created.dispose();
  }, [src]);

  // Both kinds poll while in progress (issue 28; eventos, issue 39): the
  // payload has a `status` only then.
  const live =
    state.status === "ready" && state.tournament.status !== undefined;
  useEffect(() => {
    if (!live || !loader) return;
    return startLivePolling(async () => {
      const outcome = await loader.refresh();
      if (outcome === "failed") setFailures(n => n + 1);
      return outcome; // "failed" backs the polling off
    });
  }, [live, loader]);

  const retry = () => {
    // The retry button is about to go away: keep focus on the region that
    // shows the loading status and then the tournament, not on <body>.
    container.current?.focus();
    loader?.load();
  };

  const stale = failures >= STALE_AFTER_FAILURES && loadedAt !== undefined && (
    <TournamentStaleNotice loadedAt={loadedAt} />
  );

  if (evento)
    return (
      <div ref={container} tabIndex={-1} className="outline-none">
        {state.status === "ready" && stale}
        {state.status !== "ready" && (
          <div className="mt-8">
            {state.status === "loading" && <TournamentSkeleton />}
            {state.status === "failed" && (
              <TournamentLoadError onRetry={retry} />
            )}
            {state.status === "gone" && <TournamentGone evento />}
          </div>
        )}
        {state.status === "ready" &&
          (evento.view === "agenda" ? (
            <TournamentAgenda
              initialTournament={state.tournament}
              identity={evento.identity}
              live={state.tournament.status}
            />
          ) : (
            <ActiveTournament
              initialTournament={state.tournament}
              identity={evento.identity}
              categoryOrder={state.tournament.categorias?.map(
                categoria => categoria.nombre
              )}
              live={state.tournament.status}
            />
          ))}
      </div>
    );

  return (
    <div ref={container} tabIndex={-1} className="mt-8 outline-none">
      {state.status === "loading" && <TournamentSkeleton />}
      {state.status === "failed" && <TournamentLoadError onRetry={retry} />}
      {state.status === "gone" && <TournamentGone />}
      {state.status === "ready" && (
        <>
          {stale}
          {/* The delay and the notice of the tournament in progress. */}
          {state.tournament.status && (
            <TournamentStatusNotice live={state.tournament.status} />
          )}
          <ActiveTournament
            initialTournament={state.tournament}
            showHeader={false}
            showSearch={false}
          />
        </>
      )}
    </div>
  );
}
