/**
 * Shared integrity check for archived (frozen) tournaments.
 *
 * `archiveRules` need no player registry: the site build runs them when it
 * loads archives (prerendered pages, where D1 is not available).
 * `archivePlayerRules` check the pairs against the player registry: they run
 * on `/torneo/diagnostico` against the D1 players, and in the freeze step.
 * The live, in-progress tournament is never validated here.
 */

import { tournamentDate } from "../domain/archived-tournament.js";
import {
  isLowerCategory,
  isOfficialCategory,
  type OrderedCategory,
} from "../domain/categories.js";
import type { Player } from "../domain/player.js";
import { categoryOn } from "../domain/player-official.js";
import { parseSets, type ScoringRule } from "../domain/parse-sets.js";

export type ArchiveMatch = {
  id: string;
  categoria: string;
  fase: string;
  /** ISO match date; the earliest one is the tournament date. */
  fecha?: string;
  sets: readonly unknown[];
};

export type ArchivePareja = {
  id: string;
  categoria: string;
  jugadores?: readonly string[];
};

export type ArchiveToValidate = {
  slug: string;
  nombre: string;
  parejas?: readonly ArchivePareja[];
  partidos: readonly ArchiveMatch[];
};

/** What the player-free rules check archives against. */
export type ArchiveValidationContext = {
  /** The official categories, which give the order of the category rules. */
  categories: readonly OrderedCategory[];
};

/** What the player rules check archives against: the categories and the player registry. */
export type ArchivePlayerContext = ArchiveValidationContext & {
  players: readonly Pick<Player, "id" | "categorias">[];
};

/** A rule returns one human-readable problem per violation, without the tournament prefix. */
export type ArchiveRule<Context = ArchiveValidationContext> = (
  tournament: ArchiveToValidate,
  context: Context
) => string[];

const matchesHaveScore: ArchiveRule = tournament =>
  tournament.partidos
    .filter(partido => partido.sets.length === 0)
    .map(
      partido =>
        `el partido ${partido.id} (${partido.categoria}, ${partido.fase}) está sin resultado.`
    );

const categoriesHaveFinal: ArchiveRule = tournament => {
  const categorias = new Set([
    ...(tournament.parejas ?? []).map(pareja => pareja.categoria),
    ...tournament.partidos.map(partido => partido.categoria),
  ]);
  const conFinal = new Set(
    tournament.partidos
      .filter(partido => partido.fase === "final")
      .map(partido => partido.categoria)
  );
  return [...categorias]
    .filter(categoria => !conFinal.has(categoria))
    .map(categoria => `la categoría ${categoria} no tiene final.`);
};

const categoriesAreOfficial: ArchiveRule = (tournament, context) => {
  const categorias = new Set([
    ...(tournament.parejas ?? []).map(pareja => pareja.categoria),
    ...tournament.partidos.map(partido => partido.categoria),
  ]);
  return [...categorias]
    .filter(categoria => !isOfficialCategory(categoria, context.categories))
    .map(categoria => `la categoría ${categoria} no es una categoría oficial.`);
};

/** Players of the tournament whose category history names an unknown category. */
const playerHistoriesUseOfficialCategories: ArchiveRule<
  ArchivePlayerContext
> = (tournament, context) => {
  const ids = new Set(
    (tournament.parejas ?? []).flatMap(pareja => pareja.jugadores ?? [])
  );
  return context.players
    .filter(player => ids.has(player.id))
    .flatMap(player =>
      (player.categorias ?? [])
        .filter(
          entry => !isOfficialCategory(entry.categoria, context.categories)
        )
        .map(
          entry =>
            `el jugador ${player.id} tiene la categoría ${entry.categoria} desde el ${entry.desde}, que no es una categoría oficial.`
        )
    );
};

const pairsReferenceKnownPlayers: ArchiveRule<ArchivePlayerContext> = (
  tournament,
  context
) => {
  const known = new Set(context.players.map(player => player.id));
  return (tournament.parejas ?? []).flatMap(pareja => {
    if (pareja.jugadores?.length !== 2)
      return [`la pareja ${pareja.id} está sin jugadores registrados.`];
    return pareja.jugadores
      .filter(id => !known.has(id))
      .map(
        id => `la pareja ${pareja.id} referencia al jugador desconocido ${id}.`
      );
  });
};

const playersNotBelowOfficialCategory: ArchiveRule<ArchivePlayerContext> = (
  tournament,
  context
) => {
  const fecha = tournamentDate(tournament);
  if (!fecha) return [];
  const byId = new Map(context.players.map(player => [player.id, player]));
  return (tournament.parejas ?? []).flatMap(pareja =>
    (pareja.jugadores ?? []).flatMap(id => {
      const player = byId.get(id);
      const official = player && categoryOn(player, fecha)?.categoria;
      if (
        !official ||
        !isLowerCategory(pareja.categoria, official, context.categories)
      )
        return [];
      return [
        `la pareja ${pareja.id} tiene a ${id} jugando en ${pareja.categoria}, por debajo de su categoría oficial ${official} al ${fecha}.`,
      ];
    })
  );
};

/** Rules that need no player registry; the site build runs them. */
export const archiveRules: readonly ArchiveRule[] = [
  matchesHaveScore,
  categoriesHaveFinal,
  categoriesAreOfficial,
];

/** Rules that check the pairs against the player registry. */
export const archivePlayerRules: readonly ArchiveRule<ArchivePlayerContext>[] =
  [
    pairsReferenceKnownPlayers,
    playerHistoriesUseOfficialCategories,
    playersNotBelowOfficialCategory,
  ];

export class ArchiveValidationError extends Error {
  constructor(
    readonly slug: string,
    readonly problems: readonly string[]
  ) {
    super(`Histórico ${slug} inválido: ${problems.join(" ")}`);
    this.name = "ArchiveValidationError";
  }
}

/** Converts raw `[a, b]` sets to the `"a-b"` text form, or null when any set is malformed. */
function toScoreText(sets: readonly unknown[]): string | null {
  const parts: string[] = [];
  for (const set of sets) {
    if (
      !Array.isArray(set) ||
      set.length !== 2 ||
      !set.every(score => typeof score === "number")
    )
      return null;
    parts.push(`${set[0]}-${set[1]}`);
  }
  return parts.join(" ");
}

/** One problem per match whose sets are malformed or break the scoring rule. */
function invalidScoreProblems(
  tournament: ArchiveToValidate,
  scoringRule: ScoringRule
): string[] {
  return tournament.partidos.flatMap(partido => {
    const text = toScoreText(partido.sets);
    return text !== null && parsesUnderRule(text, scoringRule)
      ? []
      : [`el partido ${partido.id} tiene un resultado inválido.`];
  });
}

function parsesUnderRule(text: string, scoringRule: ScoringRule): boolean {
  try {
    parseSets(text, scoringRule);
    return true;
  } catch {
    return false;
  }
}

/** Every problem found by the player-free rules and the scores; empty when there is none. */
export function findArchiveProblems(
  tournament: ArchiveToValidate,
  context: ArchiveValidationContext,
  scoringRule: ScoringRule
): string[] {
  return [
    ...archiveRules.flatMap(rule => rule(tournament, context)),
    ...invalidScoreProblems(tournament, scoringRule),
  ];
}

/** Every problem found by the player rules; empty when there is none. */
export function findArchivePlayerProblems(
  tournament: ArchiveToValidate,
  context: ArchivePlayerContext
): string[] {
  return archivePlayerRules.flatMap(rule => rule(tournament, context));
}

function throwIfProblems(
  tournament: ArchiveToValidate,
  problems: readonly string[]
): void {
  if (problems.length > 0) {
    throw new ArchiveValidationError(
      `${tournament.slug} (${tournament.nombre})`,
      problems
    );
  }
}

/**
 * Throws an ArchiveValidationError naming the tournament and every offending
 * match or category, with the player-free rules only (the site build, which
 * has no player registry).
 */
export function validateArchive(
  tournament: ArchiveToValidate,
  context: ArchiveValidationContext,
  scoringRule: ScoringRule
): void {
  throwIfProblems(
    tournament,
    findArchiveProblems(tournament, context, scoringRule)
  );
}

/** `validateArchive` plus the player rules, naming every offending pair too (freeze). */
export function validateArchiveWithPlayers(
  tournament: ArchiveToValidate,
  context: ArchivePlayerContext,
  scoringRule: ScoringRule
): void {
  throwIfProblems(tournament, [
    ...findArchiveProblems(tournament, context, scoringRule),
    ...findArchivePlayerProblems(tournament, context),
  ]);
}
