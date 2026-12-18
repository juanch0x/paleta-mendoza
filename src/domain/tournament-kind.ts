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
