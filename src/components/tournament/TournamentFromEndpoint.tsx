import { useEffect, useRef, useState } from "react";

import {
  createTournamentLoader,
  type TournamentLoadState,
} from "@/data/tournament-data";
import { noticeTime } from "@/domain/live-status";
import ActiveTournament from "./ActiveTournament";
import { startLivePolling } from "./live-polling";
import TournamentStatusNotice from "./TournamentStatusNotice";

type Props = {
  /** The tournament data endpoint, such as `/api/torneos/<slug>.json`. */
  src: string;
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

/** The endpoint answered 404: the tournament is gone, so no retry. */
export function TournamentGone() {
  return (
    <div role="alert" className="border-border rounded-xl border p-5">
      <p className="text-lg">Este torneo ya no está disponible.</p>
      <a
        href="/torneos/"
        className="border-accent bg-background hover:bg-accent/5 mt-4 inline-flex min-h-12 items-center rounded-full border-2 px-5 py-2 text-lg font-semibold transition"
      >
        Ver torneos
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
 * While the tournament is in progress (the payload has a `status`), it
 * refreshes every 120 seconds while the tab is visible (issue 28), so a
 * result loaded in the admin shows without a reload. A finished tournament
 * never polls, and neither does one that answered 404 (back to draft).
 * After two failed refreshes in a row it says the data is stale, until the
 * next refresh that works.
 */
export default function TournamentFromEndpoint({ src }: Props) {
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

  const live =
    state.status === "ready" && state.tournament.status !== undefined;
  useEffect(() => {
    if (!live || !loader) return;
    return startLivePolling(async () => {
      if ((await loader.refresh()) === "failed") setFailures(n => n + 1);
    });
  }, [live, loader]);

  const retry = () => {
    // The retry button is about to go away: keep focus on the region that
    // shows the loading status and then the tournament, not on <body>.
    container.current?.focus();
    loader?.load();
  };

  return (
    <div ref={container} tabIndex={-1} className="mt-8 outline-none">
      {state.status === "loading" && <TournamentSkeleton />}
      {state.status === "failed" && <TournamentLoadError onRetry={retry} />}
      {state.status === "gone" && <TournamentGone />}
      {state.status === "ready" && (
        <>
          {failures >= STALE_AFTER_FAILURES && loadedAt !== undefined && (
            <TournamentStaleNotice loadedAt={loadedAt} />
          )}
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
