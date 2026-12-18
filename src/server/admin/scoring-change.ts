import {
  MAX_BEST_OF,
  validateScoring,
  type ScoringFieldError,
  type TournamentScoring,
} from "../../domain/tournament-scoring";

// The scoring form's save (issues 21 and 25), shared by a federation
// tournament's scoring and an evento category's (issue 36): what the
// posted form asks for, and what the guarded write answered. Each page
// turns the outcome into its own response; the decisions live only here.
//
// In a draft with results, a save deletes them all, so it needs the ticked
// confirmation for the count the form showed: without it, or when the
// count changed meanwhile, nothing is written and the warning comes back.
// A save that keeps the stored scoring writes nothing.

/** The name of the set target fields: `target1` to `target5`. */
export const targetFieldName = (index: number) => `target${index + 1}`;

/** The scoring as posted: "Mejor de" and one text per set field. */
export const readScoring = (field: (name: string) => string) => ({
  bestOf: field("bestOf"),
  targets: Array.from({ length: MAX_BEST_OF }, (_, index) =>
    field(targetFieldName(index))
  ),
});

/** The posted fields of the results confirmation on the scoring form. */
export const RESULTS_CONFIRM_FIELDS = {
  /** The checkbox, posted as `si` when ticked. */
  confirm: "borrarResultados",
  /** The count the warning showed, as a hidden field. */
  count: "resultadosABorrar",
} as const;

/**
 * The warning's texts, for what the results belong to: "este torneo" (a
 * federation tournament) or "esta categoría" (an evento category, whose
 * scoring change deletes only its own results).
 */
export function resultsWarning(scope: string) {
  return {
    title: (count: number) =>
      count === 1
        ? `Cambiar la puntuación borra el resultado cargado de ${scope}. No se puede deshacer.`
        : `Cambiar la puntuación borra los ${count} resultados cargados de ${scope}. No se puede deshacer.`,
    confirm: (count: number) =>
      count === 1
        ? "Sí, quiero borrar el resultado cargado"
        : `Sí, quiero borrar los ${count} resultados cargados`,
    missing:
      "Para guardar, marcá la casilla que confirma que se borran los resultados.",
    changed: (count: number) =>
      `Mientras tanto cambiaron los resultados cargados: ahora ${count === 1 ? "hay 1" : `son ${count}`}. No se guardó nada: confirmá de nuevo.`,
  } as const;
}

export const sameScoring = (a: TournamentScoring, b: TournamentScoring) =>
  a.bestOf === b.bestOf &&
  a.targets.length === b.targets.length &&
  a.targets.every((target, index) => target === b.targets[index]);

/** What a posted scoring form came to. */
export type ScoringSubmit<Done> =
  /** The form has errors: nothing written (422). */
  | { kind: "invalid"; errors: ScoringFieldError[] }
  /** The same scoring as stored: nothing to write, nothing deleted. */
  | { kind: "unchanged" }
  /** Results would go without the confirmation for their count (409). */
  | { kind: "unconfirmed"; problem: "missing" | "changed" }
  /** Saved; `deleted` results went with it (0 when none was left). */
  | { kind: "saved"; deleted: number }
  /** The write or the recount after a refusal failed (503). */
  | { kind: "failed" }
  /** Refused, and the page's own checks answer again (gone, not a draft). */
  | { kind: "refused"; done: Done }
  /** Refused because the results changed: now `count` (409). */
  | { kind: "results-changed"; count: number }
  /** Refused, and nothing tells why: it changed meanwhile (409). */
  | { kind: "changed" };

/**
 * Saves a posted scoring form. `results`: how many results the target had
 * when the form was read. `write`: the guarded store write (only a draft,
 * only with exactly `expectedResults` results or none). `recheck`: after a
 * refused write, the page's checks again (`done`), or its results now.
 * `failed` is told which step threw, for the log.
 */
export async function submitScoring<Done>(input: {
  field: (name: string) => string;
  current: TournamentScoring | undefined;
  results: number;
  write: (
    scoring: TournamentScoring,
    expectedResults: number
  ) => Promise<{ deleted: number } | "not-editable">;
  recheck: () => Promise<{ done: Done } | { results: number }>;
  failed: (step: "write" | "counting results", error: unknown) => void;
}): Promise<ScoringSubmit<Done>> {
  const { field, results } = input;
  const validation = validateScoring(readScoring(field));
  if (!validation.ok) return { kind: "invalid", errors: validation.errors };
  if (input.current && sameScoring(input.current, validation.value)) {
    return { kind: "unchanged" };
  }

  if (results > 0) {
    const ticked = field(RESULTS_CONFIRM_FIELDS.confirm) === "si";
    const confirmed =
      ticked && field(RESULTS_CONFIRM_FIELDS.count) === String(results);
    // A tick for another count is the count changing since the form.
    if (!confirmed) {
      return { kind: "unconfirmed", problem: ticked ? "changed" : "missing" };
    }
  }

  let outcome: { deleted: number } | "not-editable";
  try {
    outcome = await input.write(validation.value, results);
  } catch (error) {
    input.failed("write", error);
    return { kind: "failed" };
  }
  if (outcome !== "not-editable") {
    return { kind: "saved", deleted: outcome.deleted };
  }

  // Refused: it left draft, or its results changed meanwhile.
  let again: { done: Done } | { results: number };
  try {
    again = await input.recheck();
  } catch (error) {
    input.failed("counting results", error);
    return { kind: "failed" };
  }
  if ("done" in again) return { kind: "refused", done: again.done };
  if (again.results !== results) {
    return { kind: "results-changed", count: again.results };
  }
  return { kind: "changed" };
}
