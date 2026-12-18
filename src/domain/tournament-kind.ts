// The two kinds of tournament the admin runs (phase 5, "reuse by
// parameterizing, don't fork"): a federation tournament (`tournaments`) and
// an evento, an unofficial tournament (`unofficial_tournaments`). The shared
// validation, permissions wording, scoring flow and guarded SQL take a kind
// and read what differs from here. Pure, no database access.
//
// The UI never says "torneo no oficial" (GLOSSARY.md): an evento is always
// "evento".

export type TournamentKind = "federation" | "evento";

export const TOURNAMENT_KINDS: readonly TournamentKind[] = [
  "federation",
  "evento",
];

/** The words a screen uses for one kind. */
export type KindWords = {
  /** "torneo", "evento". */
  noun: string;
  /** "el torneo", "el evento". */
  the: string;
  /** "este torneo", "este evento". */
  this: string;
  /** "un torneo", "un evento". */
  a: string;
};

export const KIND_WORDS: Record<TournamentKind, KindWords> = {
  federation: {
    noun: "torneo",
    the: "el torneo",
    this: "este torneo",
    a: "un torneo",
  },
  evento: {
    noun: "evento",
    the: "el evento",
    this: "este evento",
    a: "un evento",
  },
};

/**
 * The phrase "torneo" replaced by "evento" in a federation text, for the
 * evento screens: "Este torneo terminó." → "Este evento terminó.". Every
 * federation text that may reach an evento screen uses only these forms
 * (a test holds the reasons to it), so no grammar changes: both nouns are
 * masculine.
 */
export function forKind(text: string, kind: TournamentKind): string {
  if (kind === "federation") return text;
  return text.replace(/\b([Tt])orneo(s?)\b/g, (_, t: string, plural: string) =>
    t === "T" ? `Evento${plural}` : `evento${plural}`
  );
}

/**
 * What differs in the rules of the pairs of each kind (issue 37): a
 * federation player is in at most one pair per category; an evento player
 * may be in several pairs of one category (owner, 2026-12-18). The
 * unordered duplicate pair, (A, B) and (B, A), is refused in both.
 */
export const ONE_PAIR_PER_PLAYER: Record<TournamentKind, boolean> = {
  federation: true,
  evento: false,
};

/**
 * Whether starting a tournament of this kind is refused while another one
 * of it is in progress (issue 25): the federation's rule, held by the
 * partial unique index `tournaments_single_in_progress`. Eventos have none
 * (owner, 2026-12-18): several eventos and a federation tournament may be
 * in progress at once.
 */
export const ONE_IN_PROGRESS: Record<TournamentKind, boolean> = {
  federation: true,
  evento: false,
};

/**
 * The scoring a match's result is checked against: its tournament's for
 * the federation, its category's for an evento (`categoryScorings`, by the
 * category's text id). The one place that choice is made; `undefined` when
 * the stored scoring is unreadable or the category is not the evento's.
 */
export function scoringOfMatch<Scoring>(
  tournament: {
    kind?: TournamentKind;
    scoring: Scoring | undefined;
    categoryScorings?: Record<string, Scoring | undefined>;
  },
  categoryId: string
): Scoring | undefined {
  if (tournament.kind !== "evento") return tournament.scoring;
  const scorings = tournament.categoryScorings;
  return scorings && Object.hasOwn(scorings, categoryId)
    ? scorings[categoryId]
    : undefined;
}
