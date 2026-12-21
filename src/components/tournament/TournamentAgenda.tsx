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
import type { Participante, PartidoResuelto } from "@/domain/types";
import type { LiveStatus } from "@/domain/live-status";
import { FEDERATION_SCORING_RULE, type ScoringRule } from "@/domain/parse-sets";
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
  /** Header identity and links; defaults to the federation tournament. */
  identity?: TournamentViewIdentity;
  /** Already loaded (an evento from D1, issue 34): no Sheets fetch. */
  initialTournament?: ActiveTournament;
  /** The delay and notice of a D1 tournament in progress. */
  live?: LiveStatus;
};

type TournamentState =
  | { status: "missing-source" }
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      tournament: ActiveTournament;
      updatedAt: Date;
    };

const DATE_SHORTCUTS = [
  [-1, "Ayer"],
  [0, "Hoy"],
  [1, "Mañana"],
] as const;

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
const scoreFor = (partido: PartidoResuelto, side: 0 | 1) =>
  partido.sets.map(set => set[side]).join(" · ");
const dayOffsetLabel = (dayOffset: number) =>
  dayOffset === 1 ? "(+1 día)" : `(+${dayOffset} días)`;
const localDate = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Mendoza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => parts.find(part => part.type === type)?.value;
  return [value("year"), value("month"), value("day")].join("-");
};

const shiftDate = (date: string, days: number) => {
  const next = new Date(date + "T12:00:00");
  next.setDate(next.getDate() + days);
  return next.toISOString().slice(0, 10);
};

const formatDate = (date: string) =>
  new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Mendoza",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(date + "T12:00:00"));
const formatUpdatedAt = (date: Date) =>
  new Intl.DateTimeFormat("es-AR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);

function AgendaMatchCard({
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
  const phase =
    partido.fase === "grupo"
      ? "Zona " + (partido.zona ?? "única")
      : (PHASE_LABELS[partido.fase] ?? partido.fase);

  return (
    <article className="border-border bg-background rounded-xl border p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-accent text-xs font-semibold tracking-wide uppercase">
            {partido.categoria}
          </p>
          <p className="text-foreground/70 mt-1 text-sm">{phase}</p>
        </div>
        <span
          className={
            hasScore
              ? "bg-accent/15 text-accent rounded-full px-2.5 py-1 text-xs font-semibold"
              : "bg-muted rounded-full px-2.5 py-1 text-xs font-semibold"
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
              : (partido.hora ?? "A confirmar")}
        </span>
      </div>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 text-sm sm:text-base">
        <span className="min-w-0 font-medium">
          {participantName(partido.a)}
        </span>
        <span className="text-right tabular-nums">
          {scoreFor(partido, 0) || "—"}
        </span>
        <span className="min-w-0 font-medium">
          {participantName(partido.b)}
        </span>
        <span className="text-right tabular-nums">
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

export default function TournamentAgenda({
  parejasUrl,
  partidosUrl,
  statusUrl,
  scoringRule = FEDERATION_SCORING_RULE,
  identity,
  initialTournament,
  live,
}: Props) {
  const [today, setToday] = useState(() => localDate(new Date()));
  const [selectedDate, setSelectedDate] = useState(today);
  const [tournamentStatus, setTournamentStatus] = useState<TournamentStatus>();
  const [state, setState] = useState<TournamentState>(() => {
    if (initialTournament)
      return {
        status: "ready",
        tournament: initialTournament,
        updatedAt: new Date(),
      };
    if (parejasUrl && partidosUrl) {
      const cached = getCachedActiveTournament({ parejasUrl, partidosUrl });
      if (cached)
        return {
          status: "ready",
          tournament: cached.tournament,
          updatedAt: cached.updatedAt,
        };
      return { status: "loading" };
    }
    return { status: "missing-source" };
  });

  // A refreshed evento (the polling of one in progress, issue 39) replaces
  // the one on screen, as in `ActiveTournament`; adjusted while rendering.
  const [shownTournament, setShownTournament] = useState(initialTournament);
  if (initialTournament && initialTournament !== shownTournament) {
    setShownTournament(initialTournament);
    // A page left open past midnight moves to the new day, unless the
    // reader chose another one.
    const now = localDate(new Date());
    if (now !== today) {
      setToday(now);
      if (selectedDate === today) setSelectedDate(now);
    }
    setState({
      status: "ready",
      tournament: initialTournament,
      updatedAt: new Date(),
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
        setState({ status: "ready", tournament, updatedAt });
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

  const matches = useMemo(
    () =>
      state.status !== "ready"
        ? []
        : state.tournament.partidos
            .filter(visible)
            .filter(partido => partido.fecha === selectedDate)
            .sort((a, b) =>
              (a.hora ?? "23:59").localeCompare(b.hora ?? "23:59")
            ),
    [selectedDate, state]
  );
  const visibleTournamentStatus = tournamentStatus;
  const delayMinutes =
    live?.delayMinutes ?? visibleTournamentStatus?.delayMinutes;

  if (state.status === "missing-source")
    return (
      <p className="border-border rounded-lg border border-dashed p-5">
        El torneo activo todavía no está configurado.
      </p>
    );
  if (state.status === "loading")
    return (
      <p className="border-border rounded-lg border p-5">Cargando agenda…</p>
    );
  if (state.status === "error")
    return (
      <p className="border-border rounded-lg border p-5">
        No pudimos cargar la agenda. Probá de nuevo en unos minutos.
      </p>
    );

  return (
    <>
      <TournamentViewHeader activeView="agenda" identity={identity} />
      <TournamentStatusNotice status={visibleTournamentStatus} live={live} />
      <section
        className="border-border bg-muted/25 mt-8 rounded-2xl border p-5 sm:p-6"
        aria-labelledby="agenda-title"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="agenda-title" className="text-2xl font-bold sm:text-3xl">
              Agenda por día
            </h2>
          </div>
          <p className="text-foreground/70 text-sm">
            Actualizado: {formatUpdatedAt(state.updatedAt)}
          </p>
        </div>
        <div className="mt-6 grid grid-cols-3 gap-2">
          {DATE_SHORTCUTS.map(([offset, label]) => {
            const date = shiftDate(today, offset);
            const selected = date === selectedDate;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setSelectedDate(date)}
                className={
                  selected
                    ? "bg-accent text-background w-full rounded-full px-4 py-2 text-sm font-semibold"
                    : "border-border bg-background hover:border-accent w-full rounded-full border px-4 py-2 text-sm font-semibold transition"
                }
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="border-border mt-6 flex items-center justify-between gap-4 border-y py-4">
          <button
            type="button"
            onClick={() => setSelectedDate(current => shiftDate(current, -1))}
            className="border-border bg-background hover:border-accent rounded-lg border px-3 py-2 text-sm font-semibold transition"
            aria-label="Ver día anterior"
          >
            ←
          </button>
          <p className="text-center text-base font-bold capitalize sm:text-lg">
            {formatDate(selectedDate)}
          </p>
          <button
            type="button"
            onClick={() => setSelectedDate(current => shiftDate(current, 1))}
            className="border-border bg-background hover:border-accent rounded-lg border px-3 py-2 text-sm font-semibold transition"
            aria-label="Ver día siguiente"
          >
            →
          </button>
        </div>
        <div className="mt-6">
          {matches.length > 0 ? (
            <div className="space-y-3">
              <p className="text-foreground/70 text-sm">
                {matches.length}{" "}
                {matches.length === 1
                  ? "partido publicado"
                  : "partidos publicados"}
              </p>
              {matches.map(partido => (
                <AgendaMatchCard
                  key={partido.id}
                  partido={partido}
                  delayMinutes={delayMinutes}
                />
              ))}
            </div>
          ) : (
            <p className="border-border bg-background text-foreground/70 rounded-xl border border-dashed p-5 text-sm">
              No hay partidos publicados para esta fecha.
            </p>
          )}
        </div>
      </section>
    </>
  );
}
