import InvalidResultNotice from "./InvalidResultNotice";
import { useEffect, useMemo, useState } from "react";

import {
  loadActiveTournament,
  type ActiveTournament,
} from "@/data/active-tournament";
import {
  cacheActiveTournament,
  getCachedActiveTournament,
  wasPageReloaded,
} from "@/data/active-tournament-cache";
import type { TournamentStatus } from "@/data/csv";
import { loadTournamentStatus } from "@/data/tournament-status";
import { buildStandings, type StandingRow } from "@/domain/standings";
import type { LiveStatus } from "@/domain/live-status";
import { FEDERATION_SCORING_RULE, type ScoringRule } from "@/domain/parse-sets";
import type { Pareja, Participante, PartidoResuelto } from "@/domain/types";
import { estimateTournamentTime } from "@/utils/tournament-time";
import TournamentStatusNotice from "./TournamentStatusNotice";
import TournamentViewHeader, {
  type TournamentViewIdentity,
} from "./TournamentViewHeader";

type Props = {
  parejasUrl?: string;
  partidosUrl?: string;
  statusUrl?: string;
  /** Defaults to the federation rule. */
  scoringRule?: ScoringRule;
  /** Display order of categories; defaults to order of appearance. */
  categoryOrder?: readonly string[];
  initialTournament?: ActiveTournament;
  /**
   * The delay and notice of a D1 tournament in progress, shown under the
   * header (an evento page, issue 34).
   */
  live?: LiveStatus;
  showSearch?: boolean;
} & (
  | {
      /** The header shows by default, and then needs its identity. */
      showHeader?: true;
      /** Header identity and links. */
      identity: TournamentViewIdentity;
    }
  | { showHeader: false; identity?: undefined }
);

type TournamentState =
  | { status: "missing-source" }
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      tournament: ActiveTournament;
      updatedAt: Date;
      source: "live" | "archive";
    };

const PHASE_ORDER: Record<string, number> = {
  final: 0,
  semi: 1,
  cuartos: 2,
  octavos: 3,
  repechaje: 4,
};

const PHASE_LABELS: Record<string, string> = {
  grupo: "Fase de grupos",
  repechaje: "Repechaje",
  octavos: "Octavos de final",
  cuartos: "Cuartos de final",
  semi: "Semifinales",
  final: "Final",
};

const visible = (partido: PartidoResuelto) =>
  Boolean(partido.fecha) ||
  partido.sets.length > 0 ||
  Boolean(partido.resultadoInvalido);

const participantName = (participante: Participante) =>
  participante.tipo === "pareja"
    ? participante.pareja.nombre
    : participante.label;

const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-AR");

const sortByDate = (a: PartidoResuelto, b: PartidoResuelto) => {
  const aDate = a.fecha
    ? `${a.fecha}T${a.hora ?? "23:59"}`
    : "9999-12-31T23:59";
  const bDate = b.fecha
    ? `${b.fecha}T${b.hora ?? "23:59"}`
    : "9999-12-31T23:59";
  return aDate.localeCompare(bDate);
};

// Built once: creating an Intl.DateTimeFormat per match was the largest CPU
// cost of a tournament page rendered on demand in the Worker (issue 15).
const matchDateFormat = new Intl.DateTimeFormat("es-AR", {
  weekday: "short",
  day: "numeric",
  month: "short",
});

const formatDateTime = (partido: PartidoResuelto, includeTime = true) => {
  if (!partido.fecha) return "Resultado cargado";

  const date = new Date(`${partido.fecha}T00:00:00`);
  const formattedDate = matchDateFormat.format(date);

  return partido.hora && includeTime
    ? `${formattedDate} · ${partido.hora}`
    : formattedDate;
};

const scoreFor = (partido: PartidoResuelto, side: 0 | 1) =>
  partido.sets.map(set => set[side]).join(" · ");

const phaseLabel = (phase: string) => PHASE_LABELS[phase] ?? phase;
const dayOffsetLabel = (dayOffset: number) =>
  dayOffset === 1 ? "(+1 día)" : `(+${dayOffset} días)`;

function MatchCard({
  partido,
  delayMinutes,
}: {
  partido: PartidoResuelto;
  delayMinutes?: number;
}) {
  const hasScore = partido.sets.length > 0;
  const estimated =
    !hasScore && partido.hora && delayMinutes
      ? estimateTournamentTime(partido.hora, delayMinutes)
      : undefined;
  const winner = hasScore
    ? partido.sets.reduce<[number, number]>(
        ([a, b], set) => (set[0] > set[1] ? [a + 1, b] : [a, b + 1]),
        [0, 0]
      )
    : undefined;
  const aWon = winner !== undefined && winner[0] > winner[1];
  const bWon = winner !== undefined && winner[1] > winner[0];

  return (
    <article className="border-border bg-background rounded-xl border p-4 transition-shadow hover:shadow-md">
      <div className="mb-4 flex items-center justify-between gap-3 text-xs font-semibold tracking-wide uppercase">
        <span className="text-accent">
          {formatDateTime(partido, !estimated)}
        </span>
        <span
          className={
            hasScore
              ? "bg-accent/15 text-accent rounded-full px-2.5 py-1"
              : "bg-muted rounded-full px-2.5 py-1"
          }
          aria-label={
            estimated
              ? `Programado ${partido.hora}. Estimado ${estimated.time}${estimated.dayOffset ? `, ${dayOffsetLabel(estimated.dayOffset)}` : ""}.`
              : undefined
          }
        >
          {hasScore
            ? "Finalizado"
            : estimated
              ? `${partido.hora} → ~${estimated.time}${estimated.dayOffset ? ` ${dayOffsetLabel(estimated.dayOffset)}` : ""}`
              : "Programado"}
        </span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-3 text-sm sm:text-base">
        <span className={aWon ? "font-bold" : "font-medium"}>
          {participantName(partido.a)}
        </span>
        <span
          className={
            aWon
              ? "text-accent text-right font-bold tabular-nums"
              : "text-right tabular-nums"
          }
        >
          {scoreFor(partido, 0) || "—"}
        </span>
        <span className={bWon ? "font-bold" : "font-medium"}>
          {participantName(partido.b)}
        </span>
        <span
          className={
            bWon
              ? "text-accent text-right font-bold tabular-nums"
              : "text-right tabular-nums"
          }
        >
          {scoreFor(partido, 1) || "—"}
        </span>
      </div>
      {partido.resultadoInvalido && (
        <InvalidResultNotice raw={partido.resultadoInvalido.raw} />
      )}
      {partido.nota && (
        <p className="border-border text-foreground/70 mt-4 border-t pt-3 text-sm">
          {partido.nota}
        </p>
      )}
    </article>
  );
}

function StandingsTable({ rows }: { rows: StandingRow[] }) {
  return (
    <div className="border-border bg-background overflow-x-auto rounded-xl border">
      <table className="w-full min-w-135 text-sm">
        <thead className="bg-muted/70 text-left text-xs font-semibold tracking-wide uppercase">
          <tr>
            <th className="px-3 py-2">#</th>
            <th className="px-3 py-2">Pareja</th>
            <th className="px-3 py-2 text-center">PG</th>
            <th className="px-3 py-2 text-center">PP</th>
            <th className="px-3 py-2 text-center">DS</th>
            <th className="px-3 py-2 text-center">DT</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr
              key={row.pareja.id}
              className={
                row.posicion === 1
                  ? "border-border bg-accent/5 border-t"
                  : "border-border border-t"
              }
            >
              <td className="text-accent px-3 py-3 font-bold">
                {row.posicion}°
              </td>
              <td className="px-3 py-3 font-medium">{row.pareja.nombre}</td>
              <td className="px-3 py-3 text-center tabular-nums">{row.pg}</td>
              <td className="px-3 py-3 text-center tabular-nums">{row.pp}</td>
              <td className="px-3 py-3 text-center tabular-nums">
                {signed(row.dS)}
              </td>
              <td className="px-3 py-3 text-center tabular-nums">
                {signed(row.dT)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function signed(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

function Category({
  categoria,
  parejas,
  partidos,
  delayMinutes,
}: {
  categoria: string;
  parejas: Pareja[];
  partidos: PartidoResuelto[];
  delayMinutes?: number;
}) {
  const groupMatches = partidos.filter(partido => partido.fase === "grupo");
  const playoffMatches = partidos.filter(
    partido => partido.fase !== "grupo" && visible(partido)
  );
  const zones = Array.from(new Set(parejas.map(pareja => pareja.zona ?? "")));

  return (
    <section
      className="border-border bg-muted/25 mt-10 rounded-2xl border p-4 sm:p-6"
      aria-labelledby={`category-${categoria}`}
    >
      <div className="border-border flex items-end justify-between gap-4 border-b pb-4">
        <div>
          <p className="text-accent text-xs font-semibold tracking-[0.16em] uppercase">
            Categoría
          </p>
          <h2
            id={`category-${categoria}`}
            className="mt-1 text-2xl font-bold sm:text-3xl"
          >
            {categoria}
          </h2>
        </div>
        <span className="border-border bg-background rounded-full border px-3 py-1 text-xs font-semibold">
          {parejas.length} parejas
        </span>
      </div>

      {playoffMatches.length > 0 && (
        <div className="mt-8">
          {groupByPhase(playoffMatches).map(([phase, matches], index) => (
            <div key={phase} className={index > 0 ? "mt-8" : ""}>
              <h3 className="text-lg font-bold tracking-wide uppercase">
                {phaseLabel(phase)}
              </h3>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {matches.map(partido => (
                  <MatchCard
                    key={partido.id}
                    partido={partido}
                    delayMinutes={delayMinutes}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <div
        className={`mt-8 grid gap-8 lg:grid-cols-2 ${playoffMatches.length > 0 ? "border-border border-t pt-6" : ""}`}
      >
        {zones.map(zone => {
          const zonePairs = parejas.filter(
            pareja => (pareja.zona ?? "") === zone
          );
          const zoneMatches = groupMatches.filter(
            partido => (partido.zona ?? "") === zone
          );
          const scheduled = zoneMatches.filter(visible);

          return (
            <div key={zone || "unique"} className="min-w-0 pt-2">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-lg font-bold">
                  {zone ? `Zona ${zone}` : "Zona única"}
                </h3>
                <span className="text-foreground/65 text-xs">Posiciones</span>
              </div>
              <div className="mt-3">
                <StandingsTable rows={buildStandings(zonePairs, zoneMatches)} />
              </div>
              {scheduled.length > 0 && (
                <div className="mt-6 space-y-3">
                  <h4 className="text-sm font-semibold tracking-wide uppercase">
                    Partidos
                  </h4>
                  {scheduled.map(partido => (
                    <MatchCard
                      key={partido.id}
                      partido={partido}
                      delayMinutes={delayMinutes}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Listed categories first, in the given order; the rest keep their order. */
function orderCategories(
  categories: string[],
  order: readonly string[] | undefined
) {
  if (!order) return categories;
  const rank = (categoria: string) => {
    const index = order.indexOf(categoria);
    return index === -1 ? order.length : index;
  };
  return [...categories].sort((a, b) => rank(a) - rank(b));
}

function groupByPhase(partidos: PartidoResuelto[]) {
  const byPhase = new Map<string, PartidoResuelto[]>();
  for (const partido of partidos) {
    const matches = byPhase.get(partido.fase) ?? [];
    matches.push(partido);
    byPhase.set(partido.fase, matches);
  }

  return [...byPhase.entries()].sort(
    ([a], [b]) => (PHASE_ORDER[a] ?? 99) - (PHASE_ORDER[b] ?? 99)
  );
}

export default function ActiveTournament({
  parejasUrl,
  partidosUrl,
  statusUrl,
  scoringRule = FEDERATION_SCORING_RULE,
  categoryOrder,
  initialTournament,
  live,
  showSearch = true,
  ...header
}: Props) {
  // `header` keeps the props union, so a shown header has its identity.
  const headerIdentity =
    header.showHeader === false ? undefined : header.identity;
  const [searchQuery, setSearchQuery] = useState("");
  const [tournamentStatus, setTournamentStatus] = useState<TournamentStatus>();
  const [state, setState] = useState<TournamentState>(() => {
    if (initialTournament)
      return {
        status: "ready",
        tournament: initialTournament,
        updatedAt: new Date(),
        source: "archive",
      };
    if (parejasUrl && partidosUrl) {
      const cached = getCachedActiveTournament({ parejasUrl, partidosUrl });
      if (cached)
        return {
          status: "ready",
          tournament: cached.tournament,
          updatedAt: cached.updatedAt,
          source: "live",
        };
      return { status: "loading" };
    }
    return { status: "missing-source" };
  });

  // A refreshed tournament (the polling of the one in progress, issue 28)
  // replaces the one on screen; adjusted while rendering, not in an effect.
  const [shownTournament, setShownTournament] = useState(initialTournament);
  if (initialTournament && initialTournament !== shownTournament) {
    setShownTournament(initialTournament);
    setState({
      status: "ready",
      tournament: initialTournament,
      updatedAt: new Date(),
      source: "archive",
    });
  }

  useEffect(() => {
    if (initialTournament || !parejasUrl || !partidosUrl) return;

    const source = { parejasUrl, partidosUrl };
    const cached = getCachedActiveTournament(source);
    if (cached?.isFresh && !wasPageReloaded()) return;

    let cancelled = false;
    loadActiveTournament(source, scoringRule)
      .then(tournament => {
        if (cancelled) return;

        const updatedAt = new Date();
        cacheActiveTournament(source, tournament, updatedAt);
        setState({ status: "ready", tournament, updatedAt, source: "live" });
      })
      .catch(() => {
        if (!cancelled && !cached) setState({ status: "error" });
      });

    return () => {
      cancelled = true;
    };
  }, [initialTournament, parejasUrl, partidosUrl, scoringRule]);

  useEffect(() => {
    if (!statusUrl) return;

    let cancelled = false;
    loadTournamentStatus(statusUrl)
      .then(status => {
        if (!cancelled) setTournamentStatus(status);
      })
      .catch(() => {
        if (!cancelled) setTournamentStatus(undefined);
      });

    return () => {
      cancelled = true;
    };
  }, [statusUrl]);

  const tournament = state.status === "ready" ? state.tournament : undefined;
  const visibleTournamentStatus = tournamentStatus;
  const delayMinutes =
    live?.delayMinutes ?? visibleTournamentStatus?.delayMinutes;
  const matchesForSearch = useMemo(() => {
    const query = normalizeSearch(searchQuery.trim());
    if (!tournament || !query) return [];

    return tournament.partidos
      .filter(visible)
      .filter(partido =>
        normalizeSearch(
          `${participantName(partido.a)} ${participantName(partido.b)}`
        ).includes(query)
      )
      .sort(sortByDate);
  }, [searchQuery, tournament]);

  if (state.status === "missing-source") {
    return (
      <p className="border-border rounded-lg border border-dashed p-5">
        El torneo activo todavía no está configurado.
      </p>
    );
  }

  if (state.status === "loading")
    return (
      <p className="border-border rounded-lg border p-5">Cargando torneo…</p>
    );

  if (state.status === "error") {
    return (
      <p className="border-border rounded-lg border p-5">
        No pudimos cargar el torneo. Probá de nuevo en unos minutos.
      </p>
    );
  }

  const categories = orderCategories(
    Array.from(
      new Set([
        ...state.tournament.parejas.map(pareja => pareja.categoria),
        ...state.tournament.partidos.map(partido => partido.categoria),
      ])
    ),
    categoryOrder
  );

  if (categories.length === 0)
    return (
      <p className="border-border rounded-lg border p-5">
        Todavía no hay partidos publicados.
      </p>
    );

  return (
    <>
      {headerIdentity && (
        <TournamentViewHeader activeView="general" identity={headerIdentity} />
      )}

      <TournamentStatusNotice status={visibleTournamentStatus} live={live} />

      {showSearch && (
        <section
          className="border-border bg-background mt-8 rounded-2xl border p-5 sm:p-6"
          aria-labelledby="fixture-search-title"
        >
          <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
            Tu fixture
          </p>
          <h2 id="fixture-search-title" className="mt-2 text-2xl font-bold">
            ¿Cuándo juego?
          </h2>
          <p className="text-foreground/70 mt-2 text-sm">
            Buscá por tu nombre, apellido o pareja para ver todos tus partidos.
          </p>
          <label className="mt-5 block" htmlFor="fixture-search">
            <span className="sr-only">Buscar jugador o pareja</span>
            <input
              id="fixture-search"
              type="search"
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
              placeholder="Ej.: Portugal, Latuf o Portugal / Guerra"
              className="border-border bg-muted/40 focus:border-accent focus:ring-accent/20 w-full rounded-xl border px-4 py-3 text-base transition outline-none focus:ring-2"
            />
          </label>

          {searchQuery.trim() && (
            <div className="mt-5">
              {matchesForSearch.length > 0 ? (
                <div className="space-y-3">
                  <p className="text-foreground/70 text-sm">
                    {matchesForSearch.length}{" "}
                    {matchesForSearch.length === 1
                      ? "partido encontrado"
                      : "partidos encontrados"}
                  </p>
                  {matchesForSearch.map(partido => (
                    <MatchCard
                      key={partido.id}
                      partido={partido}
                      delayMinutes={delayMinutes}
                    />
                  ))}
                </div>
              ) : (
                <p className="border-border text-foreground/70 rounded-xl border border-dashed p-4 text-sm">
                  No encontramos partidos publicados para esa búsqueda.
                </p>
              )}
            </div>
          )}
        </section>
      )}
      {categories.map(categoria => (
        <Category
          key={categoria}
          categoria={categoria}
          parejas={state.tournament.parejas.filter(
            pareja => pareja.categoria === categoria
          )}
          partidos={state.tournament.partidos.filter(
            partido => partido.categoria === categoria
          )}
          delayMinutes={delayMinutes}
        />
      ))}
    </>
  );
}
