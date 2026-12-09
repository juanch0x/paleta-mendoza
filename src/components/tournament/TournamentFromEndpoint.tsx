import { useEffect, useState } from "react";

import type { ActiveTournament as TournamentData } from "@/data/active-tournament";
import { fetchTournamentData } from "@/data/tournament-data";
import ActiveTournament from "./ActiveTournament";

type Props = {
  /** The tournament data endpoint, such as `/api/torneos/<slug>.json`. */
  src: string;
};

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; tournament: TournamentData };

/**
 * Placeholder blocks that stand in for the fixture while it loads. Also the
 * server render of {@link TournamentFromEndpoint}, so the page is cheap to
 * render.
 */
export function TournamentSkeleton() {
  return (
    <div aria-busy="true" className="mt-8 space-y-4">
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

/** The fetch failed: a clear message and a retry button. */
export function TournamentLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="border-border mt-8 rounded-xl border p-5">
      <p className="text-lg">
        No pudimos cargar el torneo. Revise su conexión e intente de nuevo.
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
 * A tournament whose pairs and matches the browser fetches from `src`, then
 * renders with `ActiveTournament` as a finished tournament page always did.
 * The live tournament can reuse it once it reads the same endpoint.
 */
export default function TournamentFromEndpoint({ src }: Props) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    fetchTournamentData(src)
      .then(tournament => {
        if (!cancelled) setState({ status: "ready", tournament });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [src, attempt]);

  if (state.status === "loading") return <TournamentSkeleton />;
  if (state.status === "error")
    return <TournamentLoadError onRetry={() => setAttempt(n => n + 1)} />;
  return (
    <ActiveTournament
      initialTournament={state.tournament}
      showHeader={false}
      showSearch={false}
    />
  );
}
