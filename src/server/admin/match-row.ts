import { hasResult } from "../../domain/forgotten-matches";
import { dayOf, timeOf } from "../../domain/match-schedule";
import { GROUP_STAGE } from "../../domain/match-validation";
import type {
  MatchAdminEntry,
  MatchStage,
} from "../../data/repositories/types";
import type { RowEdit } from "./editable-row";

// One match of the matches page as its card shows it (the owner's chosen
// prototype, variant A): the time and the category and stage badges on the
// left of the first line, a red "!" (missing result, with a red border) and
// the link's chevron on its right, then one line per pair with each set's
// games on the right. The whole card is one link to the match's result
// screen (issue 24, which links on to the edit page), by the button rule
// (`rowEdit`). Whether the result is missing depends on the tournament's
// other matches, so it comes in decided (`forgottenMatches` in
// src/domain/forgotten-matches.ts). Pure.

export const A_DEFINIR = "A definir";
export const NO_TIME = "Sin hora";
export const MISSING_RESULT = "Falta cargar el resultado";

/** One set's games of one side. */
export type MatchRowGames = {
  games: number;
  /** Whether this side won the set: its games are drawn bold. */
  wonSet: boolean;
};

/** One side of the card. */
export type MatchRowSide = {
  /** The pair's names, or "A definir". */
  name: string;
  /** An empty side: "A definir", dimmed. */
  undecided: boolean;
  /** With a result: the winner is bold, the loser slightly dimmed. */
  outcome?: "won" | "lost";
  /** One entry per set, empty without a result. */
  sets: MatchRowGames[];
};

/** One match as a card of the list. */
export type MatchRowModel = {
  id: number;
  /** The card's id, the target of `#partido-<id>`. */
  anchor: string;
  /** "18:30", or "Sin hora". */
  time: string;
  /** Internal; not on the card, only on the delete confirmation. */
  number: number;
  /** "Tercera · Zona A", "Tercera · Semifinal" (the delete confirmation). */
  where: string;
  /** The category badge: "Tercera". */
  category: string;
  /** The stage badge: "Zona A" for a group match, else "Semifinal". */
  stage: string;
  sides: [MatchRowSide, MatchRowSide];
  /** "12-8, 12-10", when the match has a result. */
  result?: string;
  /** Its result was forgotten (`forgottenMatches`). */
  missingResult: boolean;
  /** Both pairs are set: the card's screen takes a result. */
  ready: boolean;
  /** `YYYY-MM-DD`, the day of its chip in the day strip; none if undated. */
  day?: string;
  note?: string;
  /**
   * The card link's accessible name: what it opens ("Cargar resultado del
   * partido de las 09:00", "Corregir resultado…", or "Abrir partido…" while
   * a pair is missing), then the badges, the pairs, the result and the note
   * (the link's name replaces its content for screen readers), so two
   * matches at the same time read apart. A missing result is not in it: the
   * mark adds its own words while it is on the card (`cardAttributes`).
   */
  label: string;
  /** The card is a link only when `edit.kind` is `link`. */
  edit: RowEdit;
};

/** `matchAnchor(id)`: `partido-<id>`. */
export const matchAnchor = (id: number) => `partido-${id}`;

/** The id of a card's missing result mark (MissingMark.astro). */
export const missingMarkId = (id: number) => `${matchAnchor(id)}-falta`;

/** "12-8, 12-10". */
export const resultText = (sets: readonly (readonly [number, number])[]) =>
  sets.map(([a, b]) => `${a}-${b}`).join(", ");

/** "Zona A" for a group match with a zone, else the stage's name. */
export function stageBadge(
  stage: Pick<MatchStage, "id" | "name"> | undefined,
  zone: string | null
): string {
  if (!stage) return "Sin etapa";
  if (stage.id === GROUP_STAGE && zone) return `Zona ${zone}`;
  return stage.name;
}

/** "Tercera · Zona A" (a group) or "Tercera · Semifinal". */
export function matchWhere(
  categoryName: string,
  stage: Pick<MatchStage, "id" | "name"> | undefined,
  zone: string | null
): string {
  const parts = [categoryName];
  if (stage && stage.id !== GROUP_STAGE) parts.push(stage.name);
  if (zone) parts.push(`Zona ${zone}`);
  else if (!stage) parts.push("Sin etapa");
  return parts.join(" · ");
}

function sidesOf(
  match: Pick<MatchAdminEntry, "sideA" | "sideB" | "sets">
): [MatchRowSide, MatchRowSide] {
  const sets = match.sets ?? [];
  const wonA = sets.filter(([a, b]) => a > b).length;
  const wonB = sets.filter(([a, b]) => b > a).length;
  // A tied set (only in bad stored data) or a level count crowns no one.
  const tied = sets.some(([a, b]) => a === b);
  const decided = sets.length > 0 && !tied && wonA !== wonB;
  const side = (
    entry: MatchAdminEntry["sideA"],
    index: 0 | 1,
    won: boolean
  ): MatchRowSide => ({
    name: entry?.name ?? A_DEFINIR,
    undecided: entry === null,
    ...(decided && { outcome: won ? "won" : "lost" }),
    sets: sets.map(set => ({
      games: set[index],
      wonSet: set[index] > set[1 - index],
    })),
  });
  return [side(match.sideA, 0, wonA > wonB), side(match.sideB, 1, wonB > wonA)];
}

/** What the card of one match shows. Pure. */
export function matchRow(
  match: MatchAdminEntry,
  context: {
    categoryName: string;
    stage: Pick<MatchStage, "id" | "name"> | undefined;
    edit: RowEdit;
    /** Whether `forgottenMatches` has it, over the whole tournament. */
    missingResult: boolean;
  }
): MatchRowModel {
  const time = timeOf(match.scheduledAt);
  const stage = stageBadge(context.stage, match.zone);
  const sides = sidesOf(match);
  const result =
    match.sets && hasResult(match) ? resultText(match.sets) : undefined;
  const ready = match.sideA !== null && match.sideB !== null;
  const day = dayOf(match.scheduledAt);
  const opens = result
    ? "Corregir resultado del partido"
    : ready
      ? "Cargar resultado del partido"
      : "Abrir partido";
  const label = [
    `${opens} ${time ? `de las ${time}` : "sin hora"}, ${context.categoryName}, ${stage}:`,
    `${sides[0].name} contra ${sides[1].name}.`,
    result ? `Resultado: ${result}.` : "",
    match.note ? `Nota: ${match.note}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    id: match.id,
    anchor: matchAnchor(match.id),
    time: time ?? NO_TIME,
    number: match.number,
    where: matchWhere(context.categoryName, context.stage, match.zone),
    category: context.categoryName,
    stage,
    sides,
    ...(result && { result }),
    missingResult: context.missingResult,
    ready,
    ...(day && { day }),
    ...(match.note && { note: match.note }),
    label,
    edit: context.edit,
  };
}

/** The id of a disabled card's reason, drawn under the card. */
export const cardReasonId = (row: Pick<MatchRowModel, "anchor">) =>
  `row-reason-${row.anchor}`;

/**
 * The attributes of the card's body. A link is named by the label, then by
 * the missing result mark ("Falta cargar el resultado.") while the card has
 * one: `aria-labelledby` points at both, and an id that is not there is
 * skipped, so the dialog can put the mark in or take it out without writing
 * the name again. A disabled edit (a limit on this match only) is a group
 * with the same name, described by the reason under it. Otherwise (a
 * finished tournament) none. Astro escapes them when it spreads them.
 */
export function cardAttributes(
  row: Pick<MatchRowModel, "id" | "anchor" | "label" | "edit">
): Record<string, string> {
  const id = `${row.anchor}-abrir`;
  const name = {
    id,
    "aria-label": row.label,
    "aria-labelledby": `${id} ${missingMarkId(row.id)}`,
  };
  if (row.edit.kind === "link") return { href: row.edit.href, ...name };
  if (row.edit.kind === "disabled")
    return {
      role: "group",
      ...name,
      "aria-describedby": cardReasonId(row),
    };
  return {};
}
