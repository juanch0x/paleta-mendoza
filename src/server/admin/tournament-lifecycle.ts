import { dayOf, dayShort, timeOf } from "../../domain/match-schedule";
import {
  finishProblems,
  type FinishCheckMatch,
  type FinishProblem,
  type FinishScoring,
} from "../../domain/tournament-finish";
import {
  forKind,
  ONE_IN_PROGRESS,
  type TournamentKind,
} from "../../domain/tournament-kind";
import type {
  MatchAdminEntry,
  TournamentAdminRecord,
  TournamentAdminRepository,
  TournamentLifecycle,
} from "../../data/repositories/types";
import {
  buttonState,
  type ButtonState,
  type FixtureFacts,
  type LifecycleAction,
  type Permission,
} from "../access/permissions";
import { finishScoringOf, scoringUnreadableOf } from "./finished-edit";
import { A_DEFINIR, matchWhere } from "./match-row";
import {
  ALL_DAYS,
  editMatchPath,
  matchesPath,
  resultPath,
} from "./tournament-matches";
import {
  defaultLog,
  errorKind,
  isPost,
  kindOf,
  loadTournament,
  permissionFor,
  tournamentNoticePath,
  tournamentPath,
  type PageResult,
  type Panel,
  type KindPageOptions,
  type TournamentNotice,
  type TournamentRef,
} from "./tournaments";

// The tournament lifecycle (issue 25): the admin starts a draft, finishes
// a tournament in progress, or sends it back to draft (issue 39: an evento
// too, through the same handlers, with no one-in-progress rule and each
// category's scoring in the finish checks). Each has its own
// page: GET shows what will happen and a confirmation button (no
// JavaScript needed), or why it cannot happen now; only POST writes. The
// write is one conditional statement in the store (`WHERE status =
// <expected>` and the rule it needs), so a stale screen cannot apply it
// twice, and a refused write is explained by checking again. Nothing ever
// leaves `finished` in phase 4 (issue 30 edits finished tournaments). The
// tournament screen links here from a bar fixed to the bottom of the
// screen (`forwardAction`); its configuration screen, for a step back, from
// a quiet row (`backwardActions`).

/** A status change of a tournament. */
export type Transition = "start" | "finish" | "return-to-draft";

const ACTION: Record<Transition, LifecycleAction> = {
  start: { type: "start-tournament" },
  finish: { type: "finish-tournament" },
  "return-to-draft": { type: "return-tournament-to-draft" },
};

/** The fixed segment of each transition's page under a tournament. */
export const LIFECYCLE_SEGMENTS: Record<Transition, string> = {
  start: "empezar",
  finish: "terminar",
  "return-to-draft": "volver-a-borrador",
};

export const lifecyclePath = (ref: TournamentRef, transition: Transition) =>
  `${tournamentPath(ref)}/${LIFECYCLE_SEGMENTS[transition]}`;

/**
 * What a transition's page reads and writes, for either kind: the
 * tournament (read only, as the pairs and matches pages), its status
 * changes, and its pairs and matches for the counts and the finish checks.
 * `inProgress` is the federation's one-in-progress read (`ONE_IN_PROGRESS`),
 * which an evento never makes.
 */
export type LifecyclePageOptions = KindPageOptions & {
  tournaments: Pick<TournamentAdminRepository, "get"> &
    TournamentLifecycle &
    Partial<Pick<TournamentAdminRepository, "inProgress">>;
};

/** The status each transition leaves the tournament in. */
const TARGET: Record<Transition, TournamentAdminRecord["status"]> = {
  start: "in_progress",
  finish: "finished",
  "return-to-draft": "draft",
};

/** The notice the tournament screen shows after each transition. */
const NOTICE: Record<Transition, TournamentNotice> = {
  start: "started",
  finish: "finished",
  "return-to-draft": "returned",
};

export const LIFECYCLE_MESSAGES = {
  /** Start refused: the stored scoring cannot be read, so it cannot be fixed. */
  scoringUnreadable:
    "No pudimos leer la puntuación del torneo. Volvé a guardarla en Puntuación y después empezalo.",
  /** Start refused: an evento category's stored scoring cannot be read. */
  categoryScoringUnreadable:
    "No pudimos leer la puntuación de una categoría del evento. Volvé a guardarla en esa categoría y después empezalo.",
  busy: (name: string) =>
    `Ya hay un torneo en juego: ${name}. Terminalo o pasalo a borrador antes de empezar este.`,
  changed:
    "El torneo cambió mientras mirabas esta pantalla. No se hizo ningún cambio: revisá lo que dice ahora.",
  save: "No pudimos hacer el cambio. Revisá tu conexión y volvé a tocar el botón.",
} as const;

/** What each transition's button and page say. */
export const LIFECYCLE_TEXTS: Record<
  Transition,
  {
    /** The button on the tournament screen and the page title. */
    label: string;
    /** One line under the button on the tournament screen. */
    hint: string;
    /** The page's question. */
    question: string;
    /** What will happen, one line each. */
    effects: readonly string[];
    /** The confirmation button. */
    confirm: string;
    /** The title of the page when it cannot happen now. */
    refusedTitle: string;
  }
> = {
  start: {
    label: "Empezar torneo",
    hint: "El torneo se ve en el sitio y la puntuación queda fija.",
    question: "¿Empezar el torneo?",
    effects: [
      "La página del torneo se ve en el sitio, con sus partidos y resultados.",
      "La puntuación ya no se puede cambiar.",
    ],
    confirm: "Sí, empezar el torneo",
    refusedTitle: "Todavía no se puede empezar",
  },
  finish: {
    label: "Terminar torneo",
    hint: "Queda cerrado y sus resultados cuentan para las estadísticas.",
    question: "¿Terminar el torneo?",
    effects: [
      "El torneo queda terminado y ya no se puede editar.",
      "Sus resultados cuentan para las estadísticas y los perfiles de los jugadores.",
      "Se borran la demora y el aviso, si había.",
    ],
    confirm: "Sí, terminar el torneo",
    refusedTitle: "Todavía no se puede terminar",
  },
  "return-to-draft": {
    label: "Pasar a borrador",
    hint: "Deja de verse en el sitio. Los resultados se guardan.",
    question: "¿Pasar el torneo a borrador?",
    effects: [
      "La página del torneo deja de verse en el sitio.",
      "Los resultados cargados se guardan.",
      "Se borran la demora y el aviso, si había.",
      "Lo podés volver a empezar más adelante.",
    ],
    confirm: "Sí, pasar a borrador",
    refusedTitle: "No se puede pasar a borrador",
  },
};

/** The texts of one transition, as {@link LIFECYCLE_TEXTS} holds them. */
export type LifecycleTexts = (typeof LIFECYCLE_TEXTS)[Transition];

/**
 * The texts of each transition for a kind: the federation's, with
 * "evento" for "torneo" (issue 39). An evento's results count for no
 * statistics or player profile (spec, "Out of scope for phase 5"), so its
 * finish says only that it closes.
 */
export function lifecycleTexts(
  kind: TournamentKind
): Record<Transition, LifecycleTexts> {
  if (kind === "federation") return LIFECYCLE_TEXTS;
  const worded = (texts: LifecycleTexts): LifecycleTexts => ({
    label: forKind(texts.label, kind),
    hint: forKind(texts.hint, kind),
    question: forKind(texts.question, kind),
    effects: texts.effects.map(effect => forKind(effect, kind)),
    confirm: forKind(texts.confirm, kind),
    refusedTitle: forKind(texts.refusedTitle, kind),
  });
  const finish = LIFECYCLE_TEXTS.finish;
  return {
    start: worded(LIFECYCLE_TEXTS.start),
    finish: worded({
      ...finish,
      hint: "Queda cerrado con sus resultados.",
      effects: finish.effects.filter(
        effect => !effect.includes("estadísticas")
      ),
    }),
    "return-to-draft": worded(LIFECYCLE_TEXTS["return-to-draft"]),
  };
}

// ---------------------------------------------------------------- screen

/** One status change the tournament screen offers. */
export type LifecycleButton = {
  transition: Transition;
  label: string;
  hint: string;
  href: string;
  /** `enabled` or `disabled` (with its reason); hidden ones are left out. */
  state: Exclude<ButtonState, { state: "hidden" }>;
};

/** The transitions that leave each status. */
const FROM: Record<TournamentAdminRecord["status"], readonly Transition[]> = {
  draft: ["start"],
  in_progress: ["finish", "return-to-draft"],
  // Nothing leaves `finished` in phase 4; its lock notice says why.
  finished: [],
};

/** The transitions that go back a step: never the screen's main action. */
const BACKWARD: readonly Transition[] = ["return-to-draft"];

/**
 * The buttons of the given transitions out of the tournament's status, by
 * the button rule; hidden ones (an operator) are left out. Pure.
 */
function buttonsFor(
  panel: Panel | undefined,
  tournament: TournamentAdminRecord,
  forward: boolean,
  fixture?: FixtureFacts
): LifecycleButton[] {
  return FROM[tournament.status]
    .filter(transition => BACKWARD.includes(transition) !== forward)
    .flatMap(transition => {
      const state = buttonState(
        permissionFor(panel, ACTION[transition], tournament, undefined, fixture)
      );
      if (state.state === "hidden") return [];
      const texts = lifecycleTexts(kindOf(tournament))[transition];
      return [
        {
          transition,
          label: texts.label,
          hint: texts.hint,
          href: lifecyclePath(tournament, transition),
          state,
        },
      ];
    });
}

/**
 * The step forward (start a draft, finish one in progress): the tournament
 * screen's only filled button, in the bar at the bottom. None when nothing
 * leaves the status or the role can never change it (an operator), and
 * then there is no bar. Starting needs the fixture's counts. Pure.
 */
export function forwardAction(
  panel: Panel | undefined,
  tournament: TournamentAdminRecord,
  fixture: FixtureFacts
): LifecycleButton | undefined {
  return buttonsFor(panel, tournament, true, fixture)[0];
}

/**
 * A step back (to draft): a quiet row at the end of the configuration
 * screen. Needs no count. Pure.
 */
export function backwardActions(
  panel: Panel | undefined,
  tournament: TournamentAdminRecord
): LifecycleButton[] {
  return buttonsFor(panel, tournament, false);
}

// ---------------------------------------------------------------- page

/** One reason a tournament cannot be finished, in plain words. */
export type FinishProblemView = {
  text: string;
  /** Where to fix it: the match's result screen, or the matches page. */
  href: string;
  linkLabel: string;
};

/**
 * A transition's page. `confirm`: what will happen, and the button
 * (`failure` after a write that failed or found the tournament changed).
 * `refused`: why it cannot happen now, with the finish problems when
 * those are the reason.
 */
export type LifecycleView =
  | {
      tournament: TournamentAdminRecord;
      transition: Transition;
      step: "confirm";
      failure?: "save" | "changed";
    }
  | {
      tournament: TournamentAdminRecord;
      transition: Transition;
      step: "refused";
      reason: string;
      problems?: FinishProblemView[];
    }
  | { failure: "load" };

/** `GET` and `POST` of `/admin/torneos/<slug>/empezar`. */
export async function startTournamentPage(
  options: LifecyclePageOptions
): Promise<PageResult<LifecycleView>> {
  return lifecyclePage(options, "start");
}

/** `GET` and `POST` of `/admin/torneos/<slug>/terminar`. */
export async function finishTournamentPage(
  options: LifecyclePageOptions
): Promise<PageResult<LifecycleView>> {
  return lifecyclePage(options, "finish");
}

/** `GET` and `POST` of `/admin/torneos/<slug>/volver-a-borrador`. */
export async function returnToDraftPage(
  options: LifecyclePageOptions
): Promise<PageResult<LifecycleView>> {
  return lifecyclePage(options, "return-to-draft");
}

/** What a check found: the transition may go ahead, or why it may not. */
type Check =
  | { kind: "ok"; tournament: TournamentAdminRecord }
  | { kind: "answer"; result: PageResult<LifecycleView> };

const LOAD_FAILURE: PageResult<LifecycleView> = {
  kind: "render",
  status: 503,
  view: { failure: "load" },
};

async function lifecyclePage(
  options: LifecyclePageOptions,
  transition: Transition
): Promise<PageResult<LifecycleView>> {
  // Refused before anything is read when the role can never do it (an
  // operator): the lifecycle is the admin's alone, whatever the tournament.
  const role = permissionFor(options.panel, ACTION[transition]);
  if (!role.allowed && role.kind === "never") return { kind: "forbidden" };

  const check = await checkTransition(options, transition);
  if (check.kind === "answer") return check.result;
  const { tournament } = check;
  if (!isPost(options.request)) {
    return confirmPage(tournament, transition, 200);
  }

  let outcome: string;
  try {
    outcome = await write(options, transition, tournament.slug);
  } catch (error) {
    (options.log ?? defaultLog)(
      `Tournaments admin: ${transition} of ${tournament.slug} failed (${errorKind(error)}).`
    );
    return confirmPage(tournament, transition, 503, "save");
  }
  if (outcome === "done") {
    return {
      kind: "redirect",
      location: tournamentNoticePath(tournament, NOTICE[transition]),
    };
  }

  // The store refused it: something changed since the check. Check again
  // to say what; if the checks find nothing, say that it changed.
  const again = await checkTransition(options, transition);
  if (again.kind === "answer") return again.result;
  (options.log ?? defaultLog)(
    `Tournaments admin: ${transition} of ${tournament.slug} refused by the store with no check problems (${outcome}).`
  );
  return confirmPage(again.tournament, transition, 409, "changed");
}

const confirmPage = (
  tournament: TournamentAdminRecord,
  transition: Transition,
  status: number,
  failure?: "save" | "changed"
): PageResult<LifecycleView> => ({
  kind: "render",
  status,
  view: {
    tournament,
    transition,
    step: "confirm",
    ...(failure && { failure }),
  },
});

const refusedPage = (
  tournament: TournamentAdminRecord,
  transition: Transition,
  reason: string,
  problems?: FinishProblemView[]
): Check => ({
  kind: "answer",
  result: {
    kind: "render",
    status: 409,
    view: {
      tournament,
      transition,
      step: "refused",
      reason,
      ...(problems && { problems }),
    },
  },
});

/** Runs the transition's write: `done`, or the store's refusal. */
async function write(
  options: LifecyclePageOptions,
  transition: Transition,
  slug: string
): Promise<string> {
  switch (transition) {
    case "start": {
      const outcome = await options.tournaments.start(slug);
      return outcome === "started" ? "done" : outcome;
    }
    case "finish": {
      const outcome = await options.tournaments.finish(slug);
      return outcome === "finished" ? "done" : outcome;
    }
    case "return-to-draft": {
      const outcome = await options.tournaments.returnToDraft(slug);
      return outcome === "returned" ? "done" : outcome;
    }
  }
}

/**
 * Reads the tournament and everything the transition depends on, and
 * decides: `ok`, or the page's answer (forbidden, not found, a failure to
 * read, or a refusal with its reason).
 */
async function checkTransition(
  options: LifecyclePageOptions,
  transition: Transition
): Promise<Check> {
  const log = options.log ?? defaultLog;
  const loaded = await loadTournament(options, `${transition} (loading)`);
  if (!loaded.found) return { kind: "answer", result: loaded.answer };
  const tournament = loaded.found;
  const action = ACTION[transition];

  // The role and the status first, so nothing more is read for a user who
  // can never do it or a tournament that is not in the right status.
  let permission: Permission = permissionFor(options.panel, action, tournament);
  if (!permission.allowed && permission.kind === "never") {
    return { kind: "answer", result: { kind: "forbidden" } };
  }

  // A repeated POST (a retry, a second tab) of a transition already done
  // lands where the first one did, with the same notice.
  if (isPost(options.request) && tournament.status === TARGET[transition]) {
    return {
      kind: "answer",
      result: {
        kind: "redirect",
        location: tournamentNoticePath(tournament, NOTICE[transition]),
      },
    };
  }
  const kind = kindOf(tournament);

  if (transition === "start") {
    // Refused for its status before the counts are read: asked again with
    // counts that would pass, a refusal can only be about something else
    // (no comparison with the reason's words).
    const beforeCounts = permissionFor(
      options.panel,
      action,
      tournament,
      undefined,
      ANY_FIXTURE
    );
    if (!beforeCounts.allowed) {
      return refusedPage(tournament, transition, beforeCounts.reason);
    }
    // A scoring the store cannot read (the tournament's, or any of an
    // evento's categories') would lock in progress unfixable, and every
    // result would be checked against it.
    if (!finishScoringOf(tournament)) {
      return refusedPage(
        tournament,
        transition,
        kind === "evento"
          ? LIFECYCLE_MESSAGES.categoryScoringUnreadable
          : LIFECYCLE_MESSAGES.scoringUnreadable
      );
    }
    let fixture: FixtureFacts;
    let other: { slug: string; name: string } | undefined;
    try {
      [fixture, other] = await Promise.all([
        readFixture(options, tournament.slug),
        readOtherInProgress(options, kind),
      ]);
    } catch (error) {
      log(
        `Tournaments admin: start (reading) of ${tournament.slug} failed (${errorKind(error)}).`
      );
      return { kind: "answer", result: LOAD_FAILURE };
    }
    permission = permissionFor(
      options.panel,
      action,
      tournament,
      undefined,
      fixture
    );
    if (!permission.allowed) {
      return refusedPage(tournament, transition, permission.reason);
    }
    if (other && other.slug !== tournament.slug) {
      return refusedPage(
        tournament,
        transition,
        LIFECYCLE_MESSAGES.busy(other.name)
      );
    }
    return { kind: "ok", tournament };
  }

  if (!permission.allowed) {
    return refusedPage(tournament, transition, permission.reason);
  }
  if (transition === "return-to-draft") return { kind: "ok", tournament };

  // Finish: the finish checks, on the tournament's matches and pairs,
  // each result read with its own scoring (an evento's, its category's).
  const scoring = finishScoringOf(tournament);
  if (!scoring) {
    return refusedPage(tournament, transition, scoringUnreadableOf(tournament));
  }
  let problems: FinishProblemView[];
  try {
    problems = await readFinishProblems(options, tournament, scoring);
  } catch (error) {
    log(
      `Tournaments admin: finish (reading) of ${tournament.slug} failed (${errorKind(error)}).`
    );
    return { kind: "answer", result: LOAD_FAILURE };
  }
  if (problems.length) {
    return refusedPage(
      tournament,
      transition,
      forKind(FINISH_REFUSAL(problems.length), kind),
      problems
    );
  }
  return { kind: "ok", tournament };
}

/** Counts that pass the start's fixture rule (one pair and one match). */
const ANY_FIXTURE: FixtureFacts = { pairs: 1, matches: 1 };

const FINISH_REFUSAL = (count: number) =>
  count === 1
    ? "Antes de terminar el torneo hay que resolver esto:"
    : `Antes de terminar el torneo hay que resolver estas ${count} cosas:`;

/**
 * The other tournament of the kind in progress, which refuses a start
 * (`ONE_IN_PROGRESS`): the federation's one read. An evento reads nothing.
 */
async function readOtherInProgress(
  options: LifecyclePageOptions,
  kind: TournamentKind
): Promise<{ slug: string; name: string } | undefined> {
  if (!ONE_IN_PROGRESS[kind]) return undefined;
  // Fail closed: a federation start never skips its rule.
  if (!options.tournaments.inProgress) {
    throw new Error("The in-progress read is missing.");
  }
  return options.tournaments.inProgress();
}

/** How many pairs and matches the tournament has: two count reads. */
async function readFixture(
  options: LifecyclePageOptions,
  slug: string
): Promise<FixtureFacts> {
  const [pairCounts, matchCounts] = await Promise.all([
    options.pairs.categoryCounts(slug),
    options.matches.counts(slug),
  ]);
  return {
    pairs: pairCounts.reduce((sum, row) => sum + row.count, 0),
    matches: matchCounts.total,
  };
}

/** A match as the finish checks see it, with what the screen says of it. */
type CheckedMatch = FinishCheckMatch & { entry: MatchAdminEntry };

/** The finish problems of the tournament, in plain words. */
async function readFinishProblems(
  options: LifecyclePageOptions,
  tournament: TournamentAdminRecord,
  scoring: FinishScoring
): Promise<FinishProblemView[]> {
  const { slug } = tournament;
  const kind = kindOf(tournament);
  // The screens of its own kind: an evento's links stay in Eventos.
  const at = { slug, kind };
  const [matches, pairCounts, categories, stages] = await Promise.all([
    options.matches.list(slug),
    options.pairs.categoryCounts(slug),
    options.pairs.categories(slug),
    options.matches.stages(),
  ]);
  const categoryName = (id: string) =>
    categories.find(category => category.id === id)?.name ?? id;

  const problems = finishProblems<CheckedMatch>(
    {
      parejas: pairCounts
        .filter(row => row.count > 0)
        .map(row => ({ categoria: row.categoryId })),
      partidos: matches.map(entry => ({
        id: String(entry.id),
        categoria: entry.categoryId,
        fase: entry.stageId,
        sets: entry.sets ?? [],
        entry,
      })),
    },
    scoring
  );

  // The matches in the list's order (date and time), then the categories.
  return problems.map(problem => {
    const view = describeProblem(problem);
    return { ...view, text: forKind(view.text, kind) };
  });

  function describeProblem(
    problem: FinishProblem<CheckedMatch>
  ): FinishProblemView {
    if (problem.kind === "no-pairs") {
      return {
        text: "El torneo no tiene parejas.",
        href: tournamentPath(at),
        linkLabel: "Ver las categorías",
      };
    }
    if (problem.kind === "no-matches") {
      return {
        text: "El torneo no tiene partidos.",
        href: matchesPath(at, { day: ALL_DAYS }),
        linkLabel: "Ver los partidos",
      };
    }
    if (problem.kind === "two-finals") {
      const name = categoryName(problem.categoria);
      return {
        text: `${name} tiene más de una final.`,
        href: matchesPath(at, {
          day: ALL_DAYS,
          categoryId: problem.categoria,
        }),
        linkLabel: `Ver los partidos de ${name}`,
      };
    }
    if (problem.kind === "no-final") {
      const name = categoryName(problem.categoria);
      return {
        text: `${name} no tiene final.`,
        href: matchesPath(at, {
          day: ALL_DAYS,
          categoryId: problem.categoria,
        }),
        linkLabel: `Ver los partidos de ${name}`,
      };
    }
    const { entry } = problem.match;
    const stage = stages.find(s => s.id === entry.stageId);
    const day = dayOf(entry.scheduledAt);
    const when = day ? `${dayShort(day)} ${timeOf(entry.scheduledAt)}` : "";
    const sides = `${entry.sideA?.name ?? A_DEFINIR} contra ${entry.sideB?.name ?? A_DEFINIR}`;
    const where = [
      matchWhere(categoryName(entry.categoryId), stage, entry.zone),
      when,
    ]
      .filter(Boolean)
      .join(" · ");
    if (!entry.sideA || !entry.sideB) {
      // No result can be loaded until both pairs are chosen.
      return {
        text: `Faltan las parejas: ${where}, ${sides}.`,
        href: editMatchPath(at, entry.id),
        linkLabel: "Elegir las parejas",
      };
    }
    const missing = problem.kind === "no-result";
    return {
      text: `${missing ? "Falta el resultado" : "El resultado no está completo"}: ${where}, ${sides}.`,
      href: resultPath(at, entry.id),
      linkLabel: missing ? "Cargar el resultado" : "Corregir el resultado",
    };
  }
}
