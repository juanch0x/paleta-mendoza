import type { Pareja, PartidoResuelto } from "./types.js";

/** A pair in an archived tournament, with the registry ids of both members. */
export type ArchivedPareja = Pareja & {
  jugadores: readonly [string, string];
};

export type ArchivedTournament = {
  slug: string;
  nombre: string;
  /** Display date such as "Octubre 2026"; never read for years (see `tournamentYear`). */
  fecha: string;
  parejas: readonly ArchivedPareja[];
  partidos: readonly PartidoResuelto[];
};

/**
 * The date a tournament is played on, for category and year lookups: the
 * earliest match date (ISO). Undefined when no match has a date.
 */
export function tournamentDate(tournament: {
  partidos: readonly { fecha?: string }[];
}): string | undefined {
  let earliest: string | undefined;
  for (const partido of tournament.partidos) {
    if (partido.fecha && (!earliest || partido.fecha < earliest))
      earliest = partido.fecha;
  }
  return earliest;
}

/**
 * The date a tournament ends on: the latest match date (ISO), normally its
 * finals. Undefined when no match has a date.
 */
export function tournamentEndDate(tournament: {
  partidos: readonly { fecha?: string }[];
}): string | undefined {
  let latest: string | undefined;
  for (const partido of tournament.partidos) {
    if (partido.fecha && (!latest || partido.fecha > latest))
      latest = partido.fecha;
  }
  return latest;
}

/** Year of an ISO date (YYYY-MM-DD). */
export function isoYear(fecha: string): number {
  return Number(fecha.slice(0, 4));
}

const MONTHS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
] as const;

/**
 * The display date of a tournament, such as "Noviembre 2026": the month and
 * year of `tournamentDate`. Empty when no match has a date.
 */
export function tournamentDisplayDate(tournament: {
  partidos: readonly { fecha?: string }[];
}): string {
  const fecha = tournamentDate(tournament);
  if (!fecha) return "";
  return `${MONTHS[Number(fecha.slice(5, 7)) - 1]} ${isoYear(fecha)}`;
}

/** The edition in a tournament name: the part before " · " ("Clausura"). */
export function editionOf(name: string): string {
  return name.split(" · ")[0];
}

/**
 * The scope line of a tournament, as `freeze` derived it: "Fase de grupos y
 * playoffs" when any match is not a group match, else "Fase de grupos".
 */
export function tournamentScope(tournament: {
  partidos: readonly { fase: string }[];
}): string {
  return tournament.partidos.some(partido => partido.fase !== "grupo")
    ? "Fase de grupos y playoffs"
    : "Fase de grupos";
}

/**
 * The year a tournament counts for: the year of `tournamentDate`. Undefined
 * when no match has a date.
 */
export function tournamentYear(tournament: {
  partidos: readonly { fecha?: string }[];
}): number | undefined {
  const fecha = tournamentDate(tournament);
  return fecha ? isoYear(fecha) : undefined;
}
