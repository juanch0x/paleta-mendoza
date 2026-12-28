import {
  checkPair,
  pairName,
  playerLabels,
  playersChange,
  playersChangeToConfirm,
  readConfirmedCount,
  resultsMoveWarning,
  selectablePlayers,
  PAIR_MESSAGES,
  type ExistingPair,
  type PairField,
  type PairFieldError,
  type PairFormInput,
  type PairState,
} from "../../domain/pair-validation";
import type {
  Category,
  PairAdminEntry,
  PairPlayerOption,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import {
  buttonState,
  finishedNote,
  pairWritesNeedDraft,
  tournamentLock,
  type ButtonState,
  type PanelRole,
} from "../access/permissions";
import { checkFinishedChange } from "./finished-edit";
import { RESERVED_TOURNAMENT_SECTIONS } from "../../domain/tournament-validation";
import {
  forKind,
  ONE_PAIR_PER_PLAYER,
  type TournamentKind,
} from "../../domain/tournament-kind";
import { rowEdit, type EditableRowModel, type RowEdit } from "./editable-row";
import {
  defaultLog,
  isPost,
  loadTournament,
  logFailure,
  permissionFor,
  readForm,
  tournamentPath,
  type PageResult,
  type Panel,
  type PlayPageOptions,
  type TournamentRef,
  kindOf,
} from "./tournaments";

// The pairs of a tournament (issue 22): the "Categorías" card of the
// tournament screen (one row per category with its pair count), the page of
// one category (its pairs by zone), and the pages that add and edit a pair. Every check
// is a pure function of src/domain/pair-validation.ts, shared with a future
// bulk loader; the store repeats the rules as its last guard, and a store
// refusal is shown as the same plain message, never as a raw error. Pairs
// are never deleted here. The admin edits pairs in any status, a finished
// tournament as a correction that must keep passing the finish checks
// (issue 30, ./finished-edit.ts); an assigned operator only in a draft
// (issue 26), which the store checks again in the write (`onlyInDraft`).

/** Whether this user's pair write must still find the tournament in draft. */
const onlyInDraft = (options: PlayPageOptions) =>
  !options.panel || pairWritesNeedDraft(options.panel.role);

export const newPairPath = (at: TournamentRef, categoryId?: string) =>
  `${tournamentPath(at)}/parejas/nueva${
    categoryId ? `?categoria=${encodeURIComponent(categoryId)}` : ""
  }`;
export const editPairPath = (at: TournamentRef, id: number | string) =>
  `${tournamentPath(at)}/parejas/${encodeURIComponent(String(id))}`;
/** A category's page in a tournament, by the category's slug (its id). */
export const tournamentCategoryPath = (at: TournamentRef, categoryId: string) =>
  `${tournamentPath(at)}/${encodeURIComponent(categoryId)}`;

export const PAIR_FAILURES = {
  load: "No pudimos cargar las parejas. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar el botón para guardar.",
  changed:
    "El torneo o la pareja cambiaron mientras la editabas (por ejemplo, el torneo terminó o la pareja ya juega un partido). No se guardó nada: volvé al torneo para ver cómo quedó.",
  conflict:
    "Esa pareja choca con otra que se cargó recién. No se guardó nada: volvé al torneo para ver las parejas cargadas.",
} as const;

/** A pair as the domain checks it: its players by slug. */
const existingOf = (pair: PairAdminEntry): ExistingPair => ({
  id: pair.id,
  categoryId: pair.categoryId,
  zone: pair.zone,
  player1: pair.player1.slug,
  player2: pair.player2.slug,
  usedByMatches: pair.usedByMatches,
  zoneHasResults: pair.zoneHasResults ?? false,
});

// ---------------------------------------------------------------- summary

/** A row of the tournament screen's "Categorías" card. */
export type CategorySummaryRow = {
  id: string;
  name: string;
  /** "8 parejas", "1 pareja" or "sin parejas". */
  countLabel: string;
  href: string;
};

export const pairCountLabel = (count: number) =>
  count === 0 ? "sin parejas" : count === 1 ? "1 pareja" : `${count} parejas`;

/**
 * The "Categorías" card: every federation category, highest first, with
 * its pair count in this tournament. Pure.
 */
export function categoriesSummary(
  slug: TournamentRef,
  categories: readonly Category[],
  counts: readonly { categoryId: string; count: number }[]
): CategorySummaryRow[] {
  const countOf = new Map(counts.map(c => [c.categoryId, c.count]));
  return categories.map(category => ({
    id: category.id,
    name: category.name,
    countLabel: pairCountLabel(countOf.get(category.id) ?? 0),
    href: tournamentCategoryPath(slug, category.id),
  }));
}

// ---------------------------------------------------------------- category

/** One zone of a category: its pairs as rows, by name. */
export type PairZoneGroup = {
  /** "Zona A" or "Sin zona"; absent when no pair of the category has a zone. */
  heading?: string;
  rows: EditableRowModel[];
};

/**
 * The pairs of one category. `add` follows the refined button rule: no
 * "Agregar pareja" when the whole tournament is locked (the page shows the
 * lock once at the top) or the role can never add. It goes straight to the
 * form for this category.
 */
export type CategoryPairs = {
  add: RowEdit;
  count: number;
  zones: PairZoneGroup[];
};

/** What the page shows of the pair actions. */
export type PairActions = { add: ButtonState; edit: ButtonState };

const byZone = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b);

/**
 * A category's pairs, by zone (zones in order, no zone last) and by name
 * within a zone, each a row with its registry names, for a user of panel
 * role `role` (a finished tournament is locked but for the admin). Pure.
 */
export function categoryPairs(
  tournament: Pick<TournamentAdminRecord, "slug" | "status" | "kind">,
  categoryId: string,
  pairs: readonly PairAdminEntry[],
  actions: PairActions,
  role?: PanelRole
): CategoryPairs {
  const finished =
    tournamentLock(tournament, kindOf(tournament), role) !== undefined;
  // A limit on every pair at once (the tournament finished, or an
  // operator's pairs while it is in progress) is one notice on the page,
  // never a disabled "Editar" on each row (the button rule).
  const locked = finished || actions.edit.state === "disabled";
  const inCategory = pairs.filter(pair => pair.categoryId === categoryId);
  const zoned = inCategory.some(pair => pair.zone !== null);
  const zones = [...new Set(inCategory.map(pair => pair.zone))].sort(byZone);

  const row = (pair: PairAdminEntry): EditableRowModel => {
    const name = pairName(pair.player1.name, pair.player2.name);
    return {
      id: `pair-${pair.id}`,
      label: "",
      value: name,
      editName: `pareja ${name}`,
      edit: rowEdit(actions.edit, editPairPath(tournament, pair.id), locked),
    };
  };

  return {
    // Shown disabled, with its reason, unless the whole tournament is locked.
    add: rowEdit(actions.add, newPairPath(tournament, categoryId), finished),
    count: inCategory.length,
    zones: zones.map(zone => ({
      ...(zoned && { heading: zone === null ? "Sin zona" : `Zona ${zone}` }),
      rows: inCategory
        .filter(pair => pair.zone === zone)
        .map(row)
        .sort((a, b) => a.value.localeCompare(b.value, "es")),
    })),
  };
}

export type CategoryNotice = "pair-added" | "pair-saved";

export type TournamentCategoryView =
  | {
      tournament: TournamentAdminRecord;
      category: { id: string; name: string };
      /** A limit on the whole tournament, shown once at the top. */
      lockNotice?: string;
      /** For the admin, once it finished: corrections are checked again. */
      finishedNote?: string;
      /**
       * A limit on every pair but not on the tournament: an operator's
       * pairs while it is in progress (issue 26), shown once at the top.
       */
      pairsLock?: string;
      pairs: CategoryPairs;
      notice?: CategoryNotice;
      /** After adding a pair: add another in this category, when allowed. */
      addAnother?: string;
    }
  | { failure: "load" };

const CATEGORY_NOTICES: Record<string, CategoryNotice> = {
  agregada: "pair-added",
  guardada: "pair-saved",
};

/**
 * A category's page in a tournament: its pairs by zone, "Agregar pareja"
 * for that category. Reads only that category's pairs. A slug that is not
 * a federation category (or is one of the reserved segments) is not found.
 */
export async function tournamentCategoryPage(
  options: PlayPageOptions
): Promise<PageResult<TournamentCategoryView>> {
  const { panel } = options;
  if (!permissionFor(panel, { type: "view-tournament-list" }).allowed) {
    return { kind: "forbidden" };
  }
  const categoryId = options.categoryId ?? "";
  if (RESERVED_TOURNAMENT_SECTIONS.includes(categoryId)) {
    return { kind: "not-found" };
  }

  const loaded = await loadTournament(options, "category (loading)");
  if (!loaded.found) return loaded.answer;
  const tournament = loaded.found;

  let categories: Category[];
  let pairs: PairAdminEntry[];
  try {
    categories = await options.pairs.categories(tournament.slug);
    const category = categories.find(c => c.id === categoryId);
    if (!category) return { kind: "not-found" };
    pairs = await options.pairs.list(tournament.slug, category.id);
  } catch (error) {
    logFailure(options.log ?? defaultLog, "category (reading pairs)", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }
  const category = categories.find(c => c.id === categoryId)!;

  const actions = pairActionsFor(panel, tournament);
  const section = categoryPairs(
    tournament,
    category.id,
    pairs,
    actions,
    panel?.role
  );
  const notice =
    CATEGORY_NOTICES[
      new URL(options.request.url).searchParams.get("pareja") ?? ""
    ];
  const lockNotice = tournamentLock(
    tournament,
    kindOf(tournament),
    panel?.role
  );
  const note = finishedNote(tournament, kindOf(tournament), panel?.role);
  const pairsLock =
    !lockNotice && actions.edit.state === "disabled"
      ? actions.edit.reason
      : undefined;
  return {
    kind: "render",
    status: 200,
    view: {
      tournament,
      category: { id: category.id, name: category.name },
      ...(lockNotice && { lockNotice }),
      ...(note && { finishedNote: note }),
      ...(pairsLock && { pairsLock }),
      pairs: section,
      ...(notice && { notice }),
      ...(notice === "pair-added" &&
        section.add.kind === "link" && { addAnother: section.add.href }),
    },
  };
}

/** The pair actions of the panel user on this tournament, by the button rule. */
export function pairActionsFor(
  panel: Panel | undefined,
  tournament: TournamentAdminRecord
): PairActions {
  return {
    add: buttonState(permissionFor(panel, { type: "add-pair" }, tournament)),
    edit: buttonState(permissionFor(panel, { type: "edit-pair" }, tournament)),
  };
}

// ---------------------------------------------------------------- forms

/** The values a pair form shows, as typed. */
export type PairFormValues = PairFormInput;

/** A category as the first step of "Agregar pareja" offers it. */
export type CategoryChoice = {
  id: string;
  name: string;
  href: string;
  /** How many pairs the category has in this tournament. */
  count: number;
};

/**
 * A pair page's view.
 * - `choose-category`: the first step of adding a pair, one link per
 *   category (the player selector depends on it).
 * - `form`: the pair form. `players` is what the selector offers (labels);
 *   `categoryLocked` is the reason the category cannot change, when a match
 *   uses the pair. `failure` as on the tournament forms.
 * - `refused`: the action does not apply now (a finished tournament).
 */
export type PairPageView =
  | {
      step: "choose-category";
      tournament: TournamentAdminRecord;
      categories: CategoryChoice[];
      /** Set when a posted category is not one of the list. */
      error?: string;
    }
  | {
      step: "form";
      mode: "new" | "edit";
      tournament: TournamentAdminRecord;
      /** The edited pair's id, when editing. */
      pairId?: number;
      categories: { value: string; label: string }[];
      /** The category the form came from: the chosen one, or the pair's. */
      categoryId: string;
      categoryName: string;
      categoryLocked?: string;
      players: string[];
      values: PairFormValues;
      errors: PairFieldError[];
      failure?: keyof typeof PAIR_FAILURES;
      /**
       * Set when the posted players would move results to new players: the
       * page shows `warning` and asks to confirm `count` before writing.
       */
      confirmResults?: { count: number; warning: string };
      /**
       * A correction to a finished tournament that would fail the finish
       * checks (issue 30): nothing was written; what would be wrong.
       */
      finishProblems?: string[];
    }
  | { tournament: TournamentAdminRecord; refused: string }
  | { failure: "load" };

/** What the pair pages read besides the tournament, in parallel. */
type PairData = {
  /** The tournament's kind: which pair rules apply (issue 37). */
  kind: TournamentKind;
  pairs: PairAdminEntry[];
  players: PairPlayerOption[];
  /** The official categories, or an evento's own, in their order. */
  categories: Category[];
};

async function loadPairData(
  options: PlayPageOptions,
  tournament: TournamentAdminRecord
): Promise<PairData> {
  const [pairs, players, categories] = await Promise.all([
    options.pairs.list(tournament.slug),
    options.pairs.players(),
    options.pairs.categories(tournament.slug),
  ]);
  return { kind: tournament.kind ?? "federation", pairs, players, categories };
}

/** The field errors in the words of the tournament's kind. */
const inKindWords = (
  errors: readonly PairFieldError[],
  kind: TournamentKind
): PairFieldError[] =>
  errors.map(error => ({ ...error, message: forKind(error.message, kind) }));

/** The common start of a pair page: permission, tournament, refusal, data. */
async function startPairPage(
  options: PlayPageOptions,
  type: "add-pair" | "edit-pair"
): Promise<
  | { done: PageResult<PairPageView> }
  | { done?: undefined; tournament: TournamentAdminRecord; data: PairData }
> {
  // Refused before anything is read when the role can never do it.
  const role = permissionFor(options.panel, { type: "view-tournament-list" });
  if (!role.allowed) return { done: { kind: "forbidden" } };

  const loaded = await loadTournament(options, `${type} (loading)`);
  if (!loaded.found) return { done: loaded.answer };
  const tournament = loaded.found;
  const permission = permissionFor(options.panel, { type }, tournament);
  if (!permission.allowed) {
    if (permission.kind === "never") return { done: { kind: "forbidden" } };
    return {
      done: {
        kind: "render",
        status: 409,
        view: { tournament, refused: permission.reason },
      },
    };
  }

  try {
    return { tournament, data: await loadPairData(options, tournament) };
  } catch (error) {
    logFailure(options.log ?? defaultLog, `${type} (reading pairs)`, error);
    return {
      done: { kind: "render", status: 503, view: { failure: "load" } },
    };
  }
}

const stateOf = (data: PairData, editing?: ExistingPair): PairState => ({
  players: data.players,
  categories: data.categories,
  existingPairs: data.pairs.map(existingOf),
  editing,
  onePairPerPlayer: ONE_PAIR_PER_PLAYER[data.kind],
});

/** The selector's labels: the registry less the players paired in the category. */
function offeredPlayers(
  data: PairData,
  categoryId: string,
  editingId?: number
): string[] {
  const labels = playerLabels(data.players);
  return selectablePlayers(
    data.players,
    data.pairs.map(existingOf),
    categoryId,
    editingId,
    ONE_PAIR_PER_PLAYER[data.kind]
  ).map(player => labels.get(player.slug) ?? player.name);
}

/** The name of the hidden field that confirms moving results. */
export const CONFIRM_RESULTS_FIELD = "confirmarResultados";

/** A posted pair form, and the result count it confirms, if any. */
const readPairPost = async (
  request: Request
): Promise<{ values: PairFormValues; confirmed: number | undefined }> => {
  const field = await readForm(request);
  return {
    values: {
      categoryId: field("categoryId"),
      player1: field("player1"),
      player2: field("player2"),
      zone: field("zone"),
    },
    confirmed: readConfirmedCount(field(CONFIRM_RESULTS_FIELD)),
  };
};

/**
 * The plain messages for a write the store refused: the same checks run
 * again against the tournament's pairs as stored now (someone saved a pair
 * in between), or none, and the page shows the generic conflict message.
 * The registry and the categories already read for this request are
 * reused; only the pairs are read again, and only on this rare path,
 * since the request's copy is what passed the checks.
 */
async function conflictErrors(
  options: PlayPageOptions,
  tournament: TournamentAdminRecord,
  data: PairData,
  values: PairFormValues,
  editingId?: number
): Promise<PairFieldError[]> {
  try {
    const pairs = await options.pairs.list(tournament.slug);
    const editing = pairs.find(pair => pair.id === editingId);
    const check = checkPair(
      values,
      stateOf({ ...data, pairs }, editing && existingOf(editing))
    );
    return check.ok ? [] : check.errors;
  } catch {
    return [];
  }
}

/** The pair as stored now, or `undefined` if gone or unreadable. */
async function currentPair(
  options: PlayPageOptions,
  tournament: TournamentAdminRecord,
  pairId: number
): Promise<PairAdminEntry | undefined> {
  try {
    const pairs = await options.pairs.list(tournament.slug);
    return pairs.find(pair => pair.id === pairId);
  } catch {
    return undefined;
  }
}

/**
 * Why the store refused a pair's new category or zone, as stored now: a
 * match took the pair meanwhile, or a group result was loaded. Empty when
 * neither applies (the generic "changed" message then).
 */
function lockErrors(
  now: PairAdminEntry,
  input: { categoryId: string; zone: string | null }
): PairFieldError[] {
  return [
    ...(now.usedByMatches && now.categoryId !== input.categoryId
      ? [
          {
            field: "categoryId" as const,
            message: PAIR_MESSAGES.categoryUsedByMatches,
          },
        ]
      : []),
    ...(now.zoneHasResults && now.zone !== input.zone
      ? [{ field: "zone" as const, message: PAIR_MESSAGES.zoneUsedByResults }]
      : []),
  ];
}

/**
 * "Agregar pareja": first the category (the selector depends on it), then
 * the form; on POST, checks the pair and adds it, and goes back to the
 * tournament screen.
 */
export async function newPairPage(
  options: PlayPageOptions
): Promise<PageResult<PairPageView>> {
  const { request, log = defaultLog } = options;
  const start = await startPairPage(options, "add-pair");
  if (start.done) return start.done;
  const { tournament, data } = start;

  const chooseCategory = (error?: string): PageResult<PairPageView> => ({
    kind: "render",
    status: error ? 422 : 200,
    view: {
      step: "choose-category",
      tournament,
      ...(error && { error }),
      categories: data.categories.map(category => ({
        id: category.id,
        name: category.name,
        href: newPairPath(tournament, category.id),
        count: data.pairs.filter(pair => pair.categoryId === category.id)
          .length,
      })),
    },
  });

  const post = isPost(request);
  const values: PairFormValues = post
    ? (await readPairPost(request)).values
    : {
        categoryId:
          new URL(request.url).searchParams.get("categoria")?.trim() ?? "",
        player1: "",
        player2: "",
        zone: "",
      };
  const category = data.categories.find(c => c.id === values.categoryId);
  if (!category)
    return chooseCategory(post ? PAIR_MESSAGES.categoryUnknown : undefined);

  const render = (
    status: number,
    errors: PairFieldError[],
    failure?: keyof typeof PAIR_FAILURES,
    finishProblems?: string[]
  ): PageResult<PairPageView> => ({
    kind: "render",
    status,
    view: {
      step: "form",
      mode: "new",
      tournament,
      categories: [],
      categoryId: category.id,
      categoryName: category.name,
      players: offeredPlayers(data, category.id),
      values,
      errors: inKindWords(errors, data.kind),
      failure,
      ...(finishProblems && { finishProblems }),
    },
  });
  if (!post) return render(200, []);

  const check = checkPair(values, stateOf(data));
  if (!check.ok) return render(422, check.errors);

  const finished = await checkFinishedChange(options, tournament, {
    kind: "add-pair",
    categoryId: check.value.categoryId,
    zone: check.value.zone,
  });
  if (!finished.ok)
    return "failure" in finished
      ? render(503, [], "save")
      : render(409, [], undefined, finished.problems);

  let outcome: "created" | "conflict" | "not-editable";
  try {
    outcome = await options.pairs.create({
      tournamentSlug: tournament.slug,
      ...check.value,
      ...(onlyInDraft(options) && { onlyInDraft: true }),
      ...finished.write,
    });
  } catch (error) {
    logFailure(log, "add pair", error);
    return render(503, [], "save");
  }
  if (outcome === "not-editable") return render(409, [], "changed");
  if (outcome === "conflict") {
    const errors = await conflictErrors(options, tournament, data, values);
    return render(409, errors, errors.length ? undefined : "conflict");
  }
  return {
    kind: "redirect",
    location: `${tournamentCategoryPath(tournament, category.id)}?pareja=agregada`,
  };
}

/**
 * A pair's form: category, players and zone. The category cannot change
 * while a match uses the pair; the players and zone can. New players for a
 * pair whose matches have results are written only after the user
 * confirmed that count (owner, 2026-12-11): the first POST answers with a
 * warning and writes nothing, the confirmed one writes, and a count that
 * changed in between (a result loaded meanwhile) warns again.
 */
export async function editPairPage(
  options: PlayPageOptions
): Promise<PageResult<PairPageView>> {
  const { request, log = defaultLog } = options;
  const start = await startPairPage(options, "edit-pair");
  if (start.done) return start.done;
  const { tournament, data } = start;

  const id = /^[1-9][0-9]{0,15}$/.test(options.pairId ?? "")
    ? Number(options.pairId)
    : undefined;
  const pair = data.pairs.find(p => p.id === id);
  if (!pair) return { kind: "not-found" };
  const labels = playerLabels(data.players);

  const post = isPost(request);
  const posted = post ? await readPairPost(request) : undefined;
  const values: PairFormValues = posted
    ? posted.values
    : {
        categoryId: pair.categoryId,
        player1: labels.get(pair.player1.slug) ?? pair.player1.name,
        player2: labels.get(pair.player2.slug) ?? pair.player2.name,
        zone: pair.zone ?? "",
      };
  const render = (
    status: number,
    errors: PairFieldError[],
    failure?: keyof typeof PAIR_FAILURES,
    confirmCount?: number,
    finishProblems?: string[]
  ): PageResult<PairPageView> => ({
    kind: "render",
    status,
    view: {
      step: "form",
      mode: "edit",
      ...(finishProblems && { finishProblems }),
      ...(confirmCount !== undefined && {
        confirmResults: {
          count: confirmCount,
          warning: resultsMoveWarning(confirmCount),
        },
      }),
      tournament,
      pairId: pair.id,
      categories: data.categories.map(c => ({ value: c.id, label: c.name })),
      categoryId: pair.categoryId,
      categoryName:
        data.categories.find(c => c.id === pair.categoryId)?.name ??
        pair.categoryId,
      ...(pair.usedByMatches && {
        categoryLocked: PAIR_MESSAGES.categoryUsedByMatches,
      }),
      players: offeredPlayers(data, pair.categoryId, pair.id),
      values,
      errors: inKindWords(errors, data.kind),
      failure,
    },
  });
  if (!post) return render(200, []);

  const check = checkPair(values, stateOf(data, existingOf(pair)));
  if (!check.ok) return render(422, check.errors);

  const current = {
    player1: pair.player1.slug,
    player2: pair.player2.slug,
    resultCount: pair.resultCount,
  };
  const toConfirm = playersChangeToConfirm(
    current,
    check.value,
    posted?.confirmed
  );
  if (toConfirm !== undefined) return render(409, [], undefined, toConfirm);
  const changesPlayers = playersChange(current, check.value);

  const finished = await checkFinishedChange(options, tournament, {
    kind: "edit-pair",
    id: pair.id,
    categoryId: check.value.categoryId,
    zone: check.value.zone,
  });
  if (!finished.ok)
    return "failure" in finished
      ? render(503, [], "save")
      : render(409, [], undefined, undefined, finished.problems);

  let outcome: "updated" | "conflict" | "not-editable";
  try {
    outcome = await options.pairs.update({
      tournamentSlug: tournament.slug,
      id: pair.id,
      ...check.value,
      // The write holds while the count the user saw (or 0) still holds.
      ...(changesPlayers && { expectedResults: pair.resultCount }),
      ...(onlyInDraft(options) && { onlyInDraft: true }),
      ...finished.write,
    });
  } catch (error) {
    logFailure(log, "edit pair", error);
    return render(503, [], "save");
  }
  if (outcome === "not-editable") {
    const now = await currentPair(options, tournament, pair.id);
    const recount = changesPlayers ? now?.resultCount : undefined;
    // A result was loaded (or cleared) between the check and the write.
    if (recount !== undefined && recount !== pair.resultCount && recount > 0)
      return render(409, [], undefined, recount);
    // A match took the pair, or a group result fixed its zone, meanwhile.
    const locks = now ? lockErrors(now, check.value) : [];
    if (locks.length) return render(409, locks);
    return render(409, [], "changed");
  }
  if (outcome === "conflict") {
    const errors = await conflictErrors(
      options,
      tournament,
      data,
      values,
      pair.id
    );
    return render(409, errors, errors.length ? undefined : "conflict");
  }
  return {
    kind: "redirect",
    location: `${tournamentCategoryPath(tournament, check.value.categoryId)}?pareja=guardada`,
  };
}

/** The form fields, in order, for the error summary. */
export const PAIR_FIELD_IDS: Record<PairField, string> = {
  categoryId: "field-categoryId",
  player1: "field-player1",
  player2: "field-player2",
  zone: "field-zone",
};
