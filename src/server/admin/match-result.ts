import { forgottenMatches, hasResult } from "../../domain/forgotten-matches";
import {
  dayShort,
  dayOf,
  mendozaNow,
  timeOf,
} from "../../domain/match-schedule";
import {
  MATCH_MESSAGES,
  MATCH_NOTE_MAX_LENGTH,
} from "../../domain/match-validation";
import {
  checkResult,
  nextPendingId,
  resultInputs,
  type ResultError,
  type SetInput,
} from "../../domain/result-entry";
import { scoringRuleOf } from "../../domain/tournament-scoring";
import { scoringOfMatch } from "../../domain/tournament-kind";
import type {
  MatchAdminEntry,
  MatchListFacts,
  MatchResultEntry,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import { buttonState } from "../access/permissions";
import { rowEdit } from "./editable-row";
import { FRAGMENT_HEADER, FRAGMENT_VALUE } from "./result-fragment";
import {
  A_DEFINIR,
  matchAnchor,
  matchRow,
  stageBadge,
  NO_TIME,
  resultText,
  type MatchRowModel,
} from "./match-row";
import {
  byDateAndTime,
  dayStrip,
  editMatchPath,
  filterQuery,
  guardOf,
  matchDays,
  matchesFilter,
  matchesPath,
  missingToggle,
  NOTICE_PARAM,
  NOTICE_VALUES,
  readMatchFilters,
  resolveFilters,
  resultPath,
  returnToMatches,
  sameSeen,
  SEEN_FIELDS,
  seenOf,
  type DayChip,
  type Forgotten,
  type MatchFilters,
  type MatchSeen,
  type MissingToggle,
} from "./tournament-matches";
import {
  defaultLog,
  errorKind,
  isPost,
  loadTournament,
  permissionFor,
  readForm,
  TOURNAMENT_FAILURES,
  tournamentPath,
  type PageResult,
  type PlayPageOptions,
  type TournamentRef,
} from "./tournaments";
import { checkFinishedChange } from "./finished-edit";

// A match's result screen (issue 24): the card of every match on the
// matches page leads here. One line per set with two number inputs, the
// note, "Guardar" and, with a result, "Borrar resultado" (with a
// confirmation that works without JavaScript). A match with an empty side
// takes no result: the screen says "Faltan las parejas" and links to the
// edit page. With JavaScript the matches page opens this same screen in a
// dialog over the list (ResultDialog.astro): it loads this page and keeps
// its form, and posts to it with the {@link FRAGMENT_HEADER} header, which
// answers the saved card (and the missing result marks, the day chips and the
// "Falta resultado" toggle of the whole list as they are now: a result can
// mark or unmark other matches) instead of the redirect a plain form gets.
//
// The writes are guarded as the match edits are (`MatchSeen`): a save after
// someone else changed the match writes nothing and shows what is stored
// now, unless what is stored now is exactly what was posted (a retry of a
// save whose answer was lost, or a clear of a match with no result left):
// that is the same success as a fresh write. Reads: the tournament and the
// one match; a write that lands also reads the tournament's matches once
// without names (`facts`), to go back to the list positioned at the next
// match to load, and the dialog's answer reads the saved match again for its
// card. Only the admin until issue 26.

/** The header the dialog posts with, to get the saved card back. */
export { FRAGMENT_HEADER, FRAGMENT_VALUE };

/** The button that says what a POST does. */
export const RESULT_ACTION_FIELD = "accion";
export const RESULT_ACTIONS = {
  save: "guardar",
  clear: "borrar",
  confirmClear: "borrar-confirmado",
} as const;
export const NOTE_FIELD = "note";

/** The field of one side's games in set `index` (0-based): `set1a`. */
export const setFieldName = (index: number, side: "a" | "b") =>
  `set${index + 1}${side}`;
/**
 * The hidden fields with the pair ids the form saw on each side: a retry
 * counts as already done only while the match still has those pairs.
 */
export const SEEN_SIDE_FIELDS = { a: "seenSideA", b: "seenSideB" } as const;

/** The id of a set's line, for the error summary and `aria-describedby`. */
export const setLineId = (set: number) => `set-${set}`;

/** An evento category's stored scoring that cannot be read. */
export const CATEGORY_SCORING_UNREADABLE =
  "No pudimos leer la puntuación guardada de esta categoría. Avisale a quien mantiene el sitio.";

export const RESULT_FAILURES = {
  load: "No pudimos cargar el partido. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar «Guardar».",
  clear:
    "No pudimos borrar el resultado. Revisá tu conexión y volvé a intentar.",
  conflict:
    "El resultado cambió desde que abriste el partido (puede haber sido otra persona u otro intento tuyo). Revisá el resultado guardado y guardá de nuevo si hace falta.",
  clearConflict:
    "El resultado cambió desde que abriste el partido (puede haber sido otra persona u otro intento tuyo), así que no se borró nada. Revisá el resultado guardado y borralo de nuevo si hace falta.",
} as const;

/** "Faltan las parejas": a match with an empty side takes no result. */
export const MISSING_SIDES =
  "Faltan las parejas. Elegí las dos parejas del partido para cargar su resultado.";

/** What every step of the screen shows about the match. */
type ResultScreen = {
  tournament: TournamentAdminRecord;
  matchId: number;
  /** "Sáb 13 feb · 18:30", or "Sin fecha". */
  when: string;
  /** The category badge, as on the match card: "Tercera". */
  category: string;
  /** The stage badge, as on the match card: "Zona A" or "Semifinal". */
  stage: string;
  /** Side A's and side B's names ("A definir" when empty). */
  sides: [string, string];
  /** Each side's players, one per line ("Ana Díaz", "Beto Paz"). */
  players: [string[], string[]];
  /** "Editar fecha, parejas o nota": the edit page, with the filters. */
  edit: string;
  /** "Cancelar": the list with the same filters, at this match. */
  back: string;
  /** The pair ids on side A and B (0: empty), posted back as seen. */
  seenSides: [number, number];
  /** This screen with the filters: the form's action. */
  action: string;
};

/**
 * What the stored match holds now, shown after a conflict. `clearing`: the
 * conflict stopped "Borrar resultado" (`clearConflict`), not a save.
 */
export type StoredNow = { result?: string; note?: string; clearing?: true };

export type ResultPageView =
  | (ResultScreen & {
      step: "form";
      /** The tournament's scoring: the client checks against it too. */
      bestOf: number;
      targets: number[];
      /** One line per set of the scoring, as typed or stored. */
      values: SetInput[];
      note: string;
      seen: MatchSeen;
      errors: ResultError[];
      noteError?: string;
      failure?: "save";
      /** Someone saved in between: what is stored now, with the message. */
      conflict?: StoredNow;
      /** Whether the match has a result. */
      hasResult: boolean;
      /**
       * "Borrar resultado" shows while the match has a result, unless the
       * tournament keeps every result (finished, issue 30).
       */
      clearable: boolean;
      /**
       * A correction to a finished tournament that would fail the finish
       * checks (issue 30): nothing was written; what would be wrong.
       */
      finishProblems?: string[];
    })
  | (ResultScreen & {
      step: "confirm-clear";
      /** "12-8, 12-10". */
      result: string;
      seen: MatchSeen;
      failure?: "clear";
    })
  | (ResultScreen & { step: "no-sides" })
  | ResultSavedView
  | { tournament: TournamentAdminRecord; refused: string; back: string }
  | { failure: "load" };

/**
 * The answer to the dialog's save or clear: the match's card as the list
 * draws it now, which matches pass the list's filters and which miss their
 * result (the order decides, so a result can change other matches), every
 * day chip and the "Falta resultado" toggle as they are now (none: the
 * toggle goes away), and the next match to load. All of it comes from the
 * one lean read of the matches. `card` is missing when the write
 * landed but the matches could not be read again: the dialog reloads the
 * list.
 */
export type ResultSavedView = {
  step: "saved";
  outcome: "saved" | "cleared";
  card?: MatchRowModel;
  /** The ids of the matches in the filtered list. */
  listed: number[];
  /** The ids of the matches with a result: a list that differs is old. */
  played: number[];
  /** The ids of the matches missing their result, listed or not. */
  forgotten: number[];
  days: DayChip[];
  missing?: MissingToggle;
  /** The next match to load after this one, in the filtered list. */
  next?: number;
  /**
   * Where a plain form goes back to, with its notice: the dialog loads it
   * when the list on screen cannot take this answer.
   */
  list: string;
};

/**
 * Whether a match is the next one to load: in the filtered list, without
 * a result, and with both pairs (a match missing a pair cannot take one).
 */
const pending =
  (filters: MatchFilters, forgotten: Forgotten) => (m: MatchListFacts) =>
    !m.sets?.length && m.ready && matchesFilter(filters, forgotten)(m);

/**
 * The match to load after `savedId`: the next pending one after it in the
 * list's date and time order, with the filters as the list applied them.
 * `forgotten` is what "Falta resultado" keeps. Pure.
 */
export function nextToLoad(
  matches: readonly MatchListFacts[],
  filters: MatchFilters,
  savedId: number,
  forgotten: Forgotten
): number | undefined {
  const isPending = pending(filters, forgotten);
  return nextPendingId(
    [...matches]
      .sort(byDateAndTime)
      .map(m => ({ id: m.id, pending: isPending(m) })),
    savedId
  );
}

/**
 * Back to the matches page after saving a result, with every filter kept
 * (a result never moves a match to another day or category, and with
 * "Falta resultado" on, the saved match leaving the list is the point), at
 * the next match to load (`#partido-<id>`). When none is left after it,
 * at the top, with the notice that says so.
 */
export function returnAfterResult(
  slug: TournamentRef,
  filters: MatchFilters,
  next: number | undefined
): string {
  const notice = next === undefined ? "result-last" : "result-saved";
  return `${tournamentPath(slug)}/partidos${filterQuery(filters, {
    [NOTICE_PARAM]: NOTICE_VALUES[notice],
  })}${next === undefined ? "" : `#${matchAnchor(next)}`}`;
}

type ResultPost = {
  action: (typeof RESULT_ACTIONS)[keyof typeof RESULT_ACTIONS];
  values: SetInput[];
  note: string;
  seen: MatchSeen | undefined;
  /** The pair ids the form saw (`undefined`: not posted). */
  sides: [number, number] | undefined;
};

async function readResultPost(
  request: Request,
  bestOf: number
): Promise<ResultPost> {
  const field = await readForm(request);
  const whole = /^[0-9]{1,9}$/;
  const version = field(SEEN_FIELDS.version);
  const number = field(SEEN_FIELDS.number);
  const sideA = field(SEEN_SIDE_FIELDS.a);
  const sideB = field(SEEN_SIDE_FIELDS.b);
  const action = field(RESULT_ACTION_FIELD);
  return {
    action:
      action === RESULT_ACTIONS.clear || action === RESULT_ACTIONS.confirmClear
        ? action
        : RESULT_ACTIONS.save,
    values: Array.from({ length: bestOf }, (_, index) => ({
      a: field(setFieldName(index, "a")),
      b: field(setFieldName(index, "b")),
    })),
    note: field(NOTE_FIELD),
    seen:
      whole.test(version) && whole.test(number)
        ? {
            version: Number(version),
            updatedAt: field(SEEN_FIELDS.updatedAt),
            number: Number(number),
          }
        : undefined,
    sides:
      whole.test(sideA) && whole.test(sideB)
        ? [Number(sideA), Number(sideB)]
        : undefined,
  };
}

const storedNow = (match: MatchAdminEntry): StoredNow => ({
  ...(match.sets?.length && { result: resultText(match.sets) }),
  ...(match.note && { note: match.note }),
});

/** Whether two results hold the same games, set by set. */
const sameSets = (
  a: readonly (readonly [number, number])[] | null,
  b: readonly (readonly [number, number])[]
) =>
  a !== null &&
  a.length === b.length &&
  a.every(([x, y], index) => x === b[index][0] && y === b[index][1]);

/** A pair's players, one per line: "Ana Díaz / Beto Paz" in two. */
const playersOf = (name: string | undefined) =>
  name ? name.split(" / ") : [A_DEFINIR];

const matchIdOf = (value: string | undefined) =>
  /^[1-9][0-9]{0,15}$/.test(value ?? "") ? Number(value) : undefined;

/**
 * The result screen of one match. GET shows the form (or "Faltan las
 * parejas"); POST saves the result and note, asks to confirm "Borrar
 * resultado", or clears the result once confirmed. A plain form goes back
 * to the filtered list; the dialog gets {@link ResultSavedView}.
 */
export async function matchResultPage(
  options: PlayPageOptions
): Promise<PageResult<ResultPageView>> {
  const { request, panel, log = defaultLog } = options;
  if (!permissionFor(panel, { type: "view-tournament-list" }).allowed) {
    return { kind: "forbidden" };
  }
  const filters = readMatchFilters(new URL(request.url).searchParams);
  const loaded = await loadTournament(options, "result (loading)");
  if (!loaded.found) return loaded.answer;
  const tournament = loaded.found;
  const slug = tournament.slug;
  // The links stay in the tournament's own section (its kind).
  const at: TournamentRef = tournament;

  const permission = permissionFor(panel, { type: "enter-result" }, tournament);
  if (!permission.allowed) {
    if (permission.kind === "never") return { kind: "forbidden" };
    return {
      kind: "render",
      status: 409,
      view: {
        tournament,
        refused: permission.reason,
        back: matchesPath(at, filters),
      },
    };
  }
  /**
   * The stored scoring cannot be read: nothing can be checked against it.
   * A federation tournament has one scoring, checked before any match read;
   * an evento's is its match's category's (issue 37), so it can only be
   * checked once the match is read.
   */
  const unreadableScoring = (): PageResult<ResultPageView> => ({
    kind: "render",
    status: 409,
    view: {
      tournament,
      refused:
        tournament.kind === "evento"
          ? CATEGORY_SCORING_UNREADABLE
          : TOURNAMENT_FAILURES.scoringUnreadable,
      back: matchesPath(at, filters),
    },
  });
  if (tournament.kind !== "evento" && !tournament.scoring)
    return unreadableScoring();
  // A finished tournament keeps its results (issue 30).
  const clearing = permissionFor(panel, { type: "clear-result" }, tournament);

  const id = matchIdOf(options.matchId);
  if (id === undefined) return { kind: "not-found" };
  /**
   * Logs a failed read or write: action, tournament, match and error kind,
   * never the error's message or what was typed.
   */
  const failed = (action: string, error: unknown) =>
    log(
      `Tournaments admin: ${action} failed (tournament ${slug}, match ${id}, ${errorKind(error)}).`
    );

  let match: MatchResultEntry | undefined;
  try {
    match = await options.matches.get(slug, id);
  } catch (error) {
    failed("result (reading)", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }
  if (!match) return { kind: "not-found" };

  // The scoring the result is checked against: the tournament's, or the
  // match's category's in an evento (issue 37).
  const scoring = scoringOfMatch(tournament, match.categoryId);
  if (!scoring) return unreadableScoring();
  const rule = scoringRuleOf(scoring);

  const fragment = request.headers.get(FRAGMENT_HEADER) === FRAGMENT_VALUE;
  const screenOf = (stored: MatchResultEntry): ResultScreen => {
    const day = dayOf(stored.scheduledAt);
    return {
      tournament,
      matchId: stored.id,
      when: day
        ? `${dayShort(day)} · ${timeOf(stored.scheduledAt) ?? NO_TIME}`
        : "Sin fecha",
      category: stored.categoryName,
      stage: stageBadge(
        { id: stored.stageId, name: stored.stageName },
        stored.zone
      ),
      sides: [stored.sideA?.name ?? A_DEFINIR, stored.sideB?.name ?? A_DEFINIR],
      players: [playersOf(stored.sideA?.name), playersOf(stored.sideB?.name)],
      edit: editMatchPath(at, stored.id, filters),
      back: `${matchesPath(at, filters)}#${matchAnchor(stored.id)}`,
      seenSides: [stored.sideA?.pairId ?? 0, stored.sideB?.pairId ?? 0],
      action: resultPath(at, stored.id, filters),
    };
  };
  const formOf = (
    status: number,
    stored: MatchResultEntry,
    form: Partial<Extract<ResultPageView, { step: "form" }>> & {
      values: SetInput[];
      note: string;
    }
  ): PageResult<ResultPageView> => ({
    kind: "render",
    status,
    view: {
      ...screenOf(stored),
      step: "form",
      bestOf: scoring.bestOf,
      targets: [...scoring.targets],
      seen: seenOf(stored),
      errors: [],
      hasResult: Boolean(stored.sets?.length),
      clearable: Boolean(stored.sets?.length) && clearing.allowed,
      ...form,
    },
  });

  const ready = match.sideA !== null && match.sideB !== null;
  if (!ready) {
    return {
      kind: "render",
      status: isPost(request) ? 409 : 200,
      view: { ...screenOf(match), step: "no-sides" },
    };
  }
  if (!isPost(request)) {
    return formOf(200, match, {
      values: resultInputs(match.sets, rule),
      note: match.note ?? "",
    });
  }

  const posted = await readResultPost(request, scoring.bestOf);
  const updatedBy = panel?.user.id ?? "";

  /**
   * Whether `now` is still the match the form was for: both pairs set, and
   * the very pairs the form saw. Only then may a stored result that equals
   * the posted one count as this request's success (`already`); a replaced
   * or emptied side is a different match, shown as a conflict.
   */
  const sameSides = (now: MatchResultEntry) =>
    posted.sides !== undefined &&
    now.sideA !== null &&
    now.sideB !== null &&
    now.sideA.pairId === posted.sides[0] &&
    now.sideB.pairId === posted.sides[1];

  /** The refusal when the tournament no longer takes results, if so. */
  const lockedNow = async (): Promise<
    PageResult<ResultPageView> | undefined
  > => {
    let fresh: TournamentAdminRecord | undefined;
    try {
      fresh = await options.tournaments.get(slug);
    } catch (error) {
      failed("result (reading the tournament again)", error);
      return { kind: "render", status: 503, view: { failure: "load" } };
    }
    if (!fresh) return { kind: "not-found" };
    const allowed = permissionFor(panel, { type: "enter-result" }, fresh);
    if (allowed.allowed) return undefined;
    if (allowed.kind === "never") return { kind: "forbidden" };
    return {
      kind: "render",
      status: 409,
      view: {
        tournament: fresh,
        refused: allowed.reason,
        back: matchesPath(at, filters),
      },
    };
  };

  /**
   * After a write the store refused: what is stored now, as a conflict, or
   * the same success as a fresh write when it already is what was asked
   * (`already`: a retry whose first answer was lost).
   */
  const refusedNow = async (
    form: { values: SetInput[]; note: string },
    already: (stored: MatchResultEntry) => "saved" | "cleared" | undefined,
    failure?: "clearConflict"
  ): Promise<PageResult<ResultPageView>> => {
    let now: MatchResultEntry | undefined;
    try {
      now = await options.matches.get(slug, id);
    } catch (error) {
      failed("result (reading again)", error);
      return { kind: "render", status: 503, view: { failure: "load" } };
    }
    if (!now) return { kind: "not-found" };
    const outcome = already(now);
    if (outcome) {
      // The store refused, so the tournament may have been finished since
      // this request checked it: read it again before calling it done.
      const lock = await lockedNow();
      if (lock) return lock;
      return done(outcome);
    }
    if (now.sideA === null || now.sideB === null)
      return {
        kind: "render",
        status: 409,
        view: { ...screenOf(now), step: "no-sides" },
      };
    // A refused clear shows the form as stored now; a refused save keeps
    // what was typed.
    return formOf(409, now, {
      ...(failure
        ? { values: resultInputs(now.sets, rule), note: now.note ?? "" }
        : form),
      conflict: { ...storedNow(now), ...(failure && { clearing: true }) },
    });
  };

  /** The write landed: back to the list, or the card for the dialog. */
  const done = async (
    outcome: "saved" | "cleared"
  ): Promise<PageResult<ResultPageView>> => {
    let matches: MatchListFacts[];
    let stored: MatchResultEntry | undefined;
    try {
      matches = await options.matches.facts(slug);
      // Only the dialog draws the card, so only it reads the match again.
      stored = fragment ? await options.matches.get(slug, id) : undefined;
    } catch (error) {
      // Written, but the list could not be read: back to it unpositioned.
      failed("result (reading the list)", error);
      const location = `${matchesPath(at, filters)}`;
      return fragment
        ? {
            kind: "render",
            status: 200,
            view: {
              step: "saved",
              outcome,
              listed: [],
              played: [],
              forgotten: [],
              days: [],
              list: location,
            },
          }
        : { kind: "redirect", location };
    }
    const now = mendozaNow(options.now);
    const resolved = resolveFilters(tournament, matches, filters, now);
    const { written } = resolved;
    const today = now.slice(0, 10);
    const forgotten = forgottenMatches(matches, today);
    const saved = matches.find(m => m.id === id);
    const next =
      outcome === "saved"
        ? nextToLoad(matches, written, id, forgotten)
        : undefined;
    const location =
      outcome === "saved"
        ? returnAfterResult(at, written, next)
        : returnToMatches(
            at,
            written,
            "result-cleared",
            saved && { match: saved, forgotten }
          );
    if (!fragment) return { kind: "redirect", location };
    const ordered = [...matches].sort(byDateAndTime);
    const missing = missingToggle(at, ordered, written, forgotten);
    return {
      kind: "render",
      status: 200,
      view: {
        step: "saved",
        outcome,
        ...(stored && {
          card: matchRow(stored, {
            categoryName: stored.categoryName,
            stage: { id: stored.stageId, name: stored.stageName },
            edit: rowEdit(
              buttonState(permission),
              resultPath(at, id, written),
              false
            ),
            missingResult: forgotten.has(id),
          }),
        }),
        listed: ordered
          .filter(matchesFilter(written, forgotten))
          .map(m => m.id),
        played: ordered.filter(hasResult).map(m => m.id),
        forgotten: [...forgotten],
        days: dayStrip(at, ordered, matchDays(ordered), resolved, {
          fallback: resolved.fallback,
          today,
          forgotten,
        }).days,
        ...(missing && { missing }),
        ...(next !== undefined && { next }),
        list: location,
      },
    };
  };

  // Clearing a finished tournament's result: refused, with what the finish
  // checks would find (the match without a result), and nothing written.
  if (
    (posted.action === RESULT_ACTIONS.clear ||
      posted.action === RESULT_ACTIONS.confirmClear) &&
    !clearing.allowed
  ) {
    const finished = await checkFinishedChange(options, tournament, {
      kind: "clear-result",
      id,
    });
    const stored = {
      values: resultInputs(match.sets, rule),
      note: match.note ?? "",
    };
    if (!finished.ok && "failure" in finished)
      return formOf(503, match, { ...stored, failure: "save" });
    return formOf(409, match, {
      ...stored,
      finishProblems:
        !finished.ok && finished.problems.length
          ? finished.problems
          : [clearing.reason],
    });
  }

  if (posted.action === RESULT_ACTIONS.clear) {
    if (!match.sets?.length)
      return formOf(200, match, {
        values: resultInputs(null, rule),
        note: match.note ?? "",
      });
    return {
      kind: "render",
      status: 200,
      view: {
        ...screenOf(match),
        step: "confirm-clear",
        result: resultText(match.sets),
        seen: posted.seen ?? seenOf(match),
      },
    };
  }

  if (posted.action === RESULT_ACTIONS.confirmClear) {
    const stored = {
      values: resultInputs(match.sets, rule),
      note: match.note ?? "",
    };
    // No result left (a retry, or someone cleared it): already done.
    const cleared = (now: MatchResultEntry) =>
      now.sets?.length || !sameSides(now) ? undefined : ("cleared" as const);
    if (cleared(match)) return done("cleared");
    if (!posted.seen || !sameSeen(posted.seen, match))
      return refusedNow(stored, cleared, "clearConflict");
    let outcome: "cleared" | "not-editable";
    try {
      outcome = await options.matches.clearResult({
        tournamentSlug: slug,
        id,
        ...guardOf(posted.seen),
        updatedBy,
      });
    } catch (error) {
      failed("clear result", error);
      return {
        kind: "render",
        status: 503,
        view: {
          ...screenOf(match),
          step: "confirm-clear",
          result: resultText(match.sets ?? []),
          seen: posted.seen,
          failure: "clear",
        },
      };
    }
    if (outcome === "not-editable")
      return refusedNow(stored, cleared, "clearConflict");
    return done("cleared");
  }

  // Save.
  const typed = { values: posted.values, note: posted.note };
  const check = checkResult(posted.values, rule);
  const note = posted.note.trim();
  const noteError =
    note.length > MATCH_NOTE_MAX_LENGTH
      ? MATCH_MESSAGES.noteTooLong
      : undefined;
  const errors = check.ok ? [] : check.errors;

  // Exactly what was posted is stored already (a retry of a save whose
  // answer was lost): the same success as a fresh save.
  const saved = (now: MatchResultEntry) =>
    sameSides(now) &&
    check.ok &&
    !noteError &&
    sameSets(now.sets, check.sets) &&
    (now.note ?? "") === note
      ? ("saved" as const)
      : undefined;

  // Someone saved in between: write nothing, show what is stored now, and
  // keep what was typed, with the form now on the stored version.
  if (!posted.seen || !sameSeen(posted.seen, match)) {
    if (saved(match)) return done("saved");
    return formOf(409, match, {
      ...typed,
      errors,
      ...(noteError && { noteError }),
      conflict: storedNow(match),
    });
  }
  if (!check.ok || noteError)
    return formOf(422, match, {
      ...typed,
      seen: posted.seen,
      errors,
      ...(noteError && { noteError }),
    });

  const finished = await checkFinishedChange(options, tournament, {
    kind: "save-result",
    id,
    sets: check.sets,
  });
  if (!finished.ok)
    return "failure" in finished
      ? formOf(503, match, { ...typed, seen: posted.seen, failure: "save" })
      : formOf(409, match, {
          ...typed,
          seen: posted.seen,
          finishProblems: finished.problems,
        });

  let outcome: "saved" | "not-editable";
  try {
    outcome = await options.matches.saveResult({
      tournamentSlug: slug,
      id,
      ...guardOf(posted.seen),
      sets: check.sets,
      note: note || null,
      scoring,
      updatedBy,
      ...finished.write,
    });
  } catch (error) {
    failed("save result", error);
    return formOf(503, match, { ...typed, seen: posted.seen, failure: "save" });
  }
  // Changed meanwhile (the match, or the tournament's scoring or status):
  // what is stored now, unless it is what was posted.
  if (outcome === "not-editable") return refusedNow(typed, saved);
  return done("saved");
}
