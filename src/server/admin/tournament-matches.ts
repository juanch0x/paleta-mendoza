import {
  dayButtonLabel,
  dayHeading,
  dayOf,
  isRealDay,
  mendozaToday,
  timeOf,
} from "../../domain/match-schedule";
import {
  checkMatch,
  GROUP_STAGE,
  MATCH_FIELDS,
  MATCH_MESSAGES,
  repeatedPairing,
  zonesOf,
  type MatchField,
  type MatchFieldError,
  type MatchFormInput,
  type MatchPairing,
  type MatchSlot,
  type MatchState,
} from "../../domain/match-validation";
import { cleanZone } from "../../domain/pair-validation";
import type {
  Category,
  MatchAdminEntry,
  MatchGuard,
  MatchPairOption,
  MatchStage,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import {
  buttonState,
  tournamentLock,
  type ButtonState,
} from "../access/permissions";
import { rowEdit, type RowEdit } from "./editable-row";
import { tournamentCategoryPath } from "./tournament-pairs";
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
  type TournamentPageOptions,
} from "./tournaments";

// The matches of a tournament (issue 23). Matches are not per category: one
// page lists every match of the tournament by date and time, grouped by
// day, with filters (Día, Categoría, Estado) kept in the URL query so they
// work without JavaScript and combine. The page reads the tournament's
// matches once, with their side names, and builds both the filter buttons
// and the list from that read. Every link out of the list (add, edit)
// carries the filters, and every save comes back to the same filtered list,
// at the saved match (`#partido-<id>`); issue 24 hangs the result form on
// the same rows and the same return. Every check is a pure function of
// src/domain/match-validation.ts; the store repeats the rules as its last
// guard, and a store refusal is shown as a plain message, never as a raw
// error. Only the admin until issue 26.

// ---------------------------------------------------------------- filters

/** The Estado filter values, as the URL spells them. */
export const MATCH_STATUS_FILTERS = ["sin-resultado", "con-resultado"] as const;
export type MatchStatusFilter = (typeof MATCH_STATUS_FILTERS)[number];

/** The filters of the matches page; an absent one is "all". */
export type MatchFilters = {
  /** `YYYY-MM-DD`. */
  day?: string;
  categoryId?: string;
  status?: MatchStatusFilter;
};

/** The query keys of the filters (Spanish, like the paths). */
export const FILTER_KEYS = {
  day: "dia",
  categoryId: "categoria",
  status: "estado",
} as const;

/** The filters in a URL query; a malformed value is ignored (all). */
export function readMatchFilters(query: URLSearchParams): MatchFilters {
  const day = query.get(FILTER_KEYS.day)?.trim() ?? "";
  const categoryId = query.get(FILTER_KEYS.categoryId)?.trim() ?? "";
  const status = query.get(FILTER_KEYS.status)?.trim() ?? "";
  return {
    ...(isRealDay(day) && { day }),
    ...(/^[a-z0-9-]{1,40}$/.test(categoryId) && { categoryId }),
    ...((MATCH_STATUS_FILTERS as readonly string[]).includes(status) && {
      status: status as MatchStatusFilter,
    }),
  };
}

/**
 * The filters as a query string (`?dia=…&categoria=…&estado=…`, always in
 * that order), with `extra` pairs after them; empty when there is nothing.
 */
export function filterQuery(
  filters: MatchFilters,
  extra: Record<string, string> = {}
): string {
  const query = new URLSearchParams();
  if (filters.day) query.set(FILTER_KEYS.day, filters.day);
  if (filters.categoryId) query.set(FILTER_KEYS.categoryId, filters.categoryId);
  if (filters.status) query.set(FILTER_KEYS.status, filters.status);
  for (const [key, value] of Object.entries(extra)) query.set(key, value);
  const text = query.toString();
  return text ? `?${text}` : "";
}

// ---------------------------------------------------------------- paths

export const matchesPath = (slug: string, filters: MatchFilters = {}) =>
  `${tournamentPath(slug)}/partidos${filterQuery(filters)}`;
export const newMatchPath = (slug: string, filters: MatchFilters = {}) =>
  `${tournamentPath(slug)}/partidos/nuevo${filterQuery(filters)}`;
export const editMatchPath = (
  slug: string,
  id: number | string,
  filters: MatchFilters = {}
) =>
  `${tournamentPath(slug)}/partidos/${encodeURIComponent(String(id))}${filterQuery(filters)}`;
export const deleteMatchPath = (
  slug: string,
  id: number | string,
  filters: MatchFilters = {}
) =>
  `${tournamentPath(slug)}/partidos/${encodeURIComponent(String(id))}/borrar${filterQuery(filters)}`;

/** The anchor of a match's row on the matches page. */
export const matchAnchor = (id: number) => `partido-${id}`;

/** What the matches page confirms after a write. */
export type MatchNotice = "added" | "saved" | "deleted";
const NOTICE_PARAM = "partido";
const NOTICE_VALUES: Record<MatchNotice, string> = {
  added: "agregado",
  saved: "guardado",
  deleted: "borrado",
};

/** A filter, by its field in {@link MatchFilters}. */
export type FilterName = keyof MatchFilters;
const FILTER_NAMES: readonly FilterName[] = ["day", "categoryId", "status"];

/** The query keys of the filters a save dropped, and of the saved match. */
const DROPPED_PARAM = "fuera";
const SAVED_PARAM = "cual";

/** The match as the filters see it. */
type FilteredFacts = Pick<
  MatchAdminEntry,
  "scheduledAt" | "categoryId" | "sets"
>;

/**
 * The filters that would hide `match` (its day, category or state no
 * longer matches them). Pure.
 */
export function hidingFilters(
  filters: MatchFilters,
  match: FilteredFacts
): FilterName[] {
  return FILTER_NAMES.filter(
    name =>
      filters[name] !== undefined &&
      !matchesFilter({ [name]: filters[name] })(match)
  );
}

/**
 * Back to the matches page with the same filters, with a notice and, for a
 * match still there, positioned at its row. When the saved match no longer
 * passes a filter (it moved to another day or category, or a new one was
 * created outside the filters), only those filters are dropped, so its row
 * is shown, and the page says why (`fuera` and `cual` in the query).
 */
export function returnToMatches(
  slug: string,
  filters: MatchFilters,
  notice: MatchNotice,
  saved?: { id: number } & FilteredFacts
): string {
  const dropped = saved ? hidingFilters(filters, saved) : [];
  const kept = { ...filters };
  for (const name of dropped) delete kept[name];
  return `${tournamentPath(slug)}/partidos${filterQuery(kept, {
    [NOTICE_PARAM]: NOTICE_VALUES[notice],
    ...(dropped.length && {
      [DROPPED_PARAM]: dropped.map(name => FILTER_KEYS[name]).join(","),
      [SAVED_PARAM]: String(saved?.id),
    }),
  })}${saved ? `#${matchAnchor(saved.id)}` : ""}`;
}

/**
 * Why the saved match is shown without some filters: one sentence per
 * dropped filter ("El partido pasó al domingo 14 de febrero.", "Se guardó
 * en Segunda."), then that the filters were taken off. Pure.
 */
export function movedNotes(
  query: URLSearchParams,
  matches: readonly MatchAdminEntry[],
  categories: readonly Category[]
): string[] {
  const keys = (query.get(DROPPED_PARAM) ?? "").split(",");
  const dropped = FILTER_NAMES.filter(name => keys.includes(FILTER_KEYS[name]));
  const match = matches.find(m => String(m.id) === query.get(SAVED_PARAM));
  if (!match || dropped.length === 0) return [];
  const notes = dropped.map(name => {
    if (name === "day") {
      const day = dayOf(match.scheduledAt);
      return day
        ? `El partido pasó al ${dayHeading(day).replace(/^./, c => c.toLowerCase())}.`
        : "El partido quedó sin fecha.";
    }
    if (name === "categoryId")
      return `Se guardó en ${categories.find(c => c.id === match.categoryId)?.name ?? match.categoryId}.`;
    return match.sets
      ? "El partido tiene resultado."
      : "El partido no tiene resultado.";
  });
  notes.push(
    dropped.length === 1
      ? "Para mostrártelo, se quitó ese filtro."
      : "Para mostrártelo, se quitaron esos filtros."
  );
  return notes;
}

const noticeOf = (query: URLSearchParams): MatchNotice | undefined =>
  (Object.keys(NOTICE_VALUES) as MatchNotice[]).find(
    notice => NOTICE_VALUES[notice] === query.get(NOTICE_PARAM)
  );

export const MATCH_FAILURES = {
  load: "No pudimos cargar los partidos. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar el botón para guardar.",
  changed:
    "El partido o el torneo cambiaron mientras lo editabas (por ejemplo, alguien cargó el resultado o el torneo terminó). No se guardó nada: abrí el partido de nuevo para ver cómo quedó.",
  conflict:
    "Ese partido choca con otro que se cargó recién. No se guardó nada: volvé a la lista para ver los partidos cargados.",
  notDeleted:
    "No se borró: el partido cambió mientras tanto (por ejemplo, ya tiene resultado). Volvé a la lista para ver cómo quedó.",
  deleteFailed:
    "No pudimos borrar el partido. Revisá tu conexión y volvé a intentar.",
} as const;

// ---------------------------------------------------------------- summary

/** The "Partidos" row of the tournament screen. */
export type MatchesSummaryRow = {
  href: string;
  /** "21 · 5 sin resultado", "21 · todos con resultado" or "sin partidos". */
  countLabel: string;
};

/** The "Partidos" row from the two counts. Pure. */
export function matchesSummary(
  slug: string,
  counts: { total: number; withoutResult: number }
): MatchesSummaryRow {
  const { total, withoutResult } = counts;
  return {
    href: matchesPath(slug),
    countLabel:
      total === 0
        ? "sin partidos"
        : withoutResult === 0
          ? `${total} · todos con resultado`
          : `${total} · ${withoutResult} sin resultado`,
  };
}

// ---------------------------------------------------------------- list

/** One match as a row of the list. */
export type MatchRowModel = {
  id: number;
  /** The row's id, the target of `#partido-<id>`. */
  anchor: string;
  /** "18:30", or "Sin hora". */
  time: string;
  number: number;
  /** "Tercera · Zona A", "Tercera · Semifinal". */
  where: string;
  /** The pair names, or "A definir". */
  sideA: string;
  sideB: string;
  /** "12-8, 12-10", when the match has a result. */
  result?: string;
  note?: string;
  /** Read after "Editar" by screen readers. */
  editName: string;
  edit: RowEdit;
};

/** One day of the list. */
export type MatchDayGroup = {
  /** `YYYY-MM-DD`, or `sin-fecha`. */
  key: string;
  /** "Sábado 13 de febrero", or "Sin fecha". */
  heading: string;
  rows: MatchRowModel[];
};

/** A filter toggle: a link to the list with that filter changed. */
export type FilterButton = { label: string; href: string; selected: boolean };

export type FilterGroup = {
  /** "Día", "Categoría", "Estado". */
  name: string;
  buttons: FilterButton[];
};

/** What the list shows, by the button rule. */
export type MatchesList = {
  /** "Agregar partido", with the filtered category preselected. */
  add: RowEdit;
  /** Every match of the tournament, before filtering. */
  total: number;
  /** Empty when the tournament has no matches. */
  filterGroups: FilterGroup[];
  groups: MatchDayGroup[];
  /** Whether any filter is on. */
  filtered: boolean;
  /** The list with no filter. */
  clearHref: string;
};

/** The match actions of the panel user on this tournament. */
export type MatchActions = { add: ButtonState; edit: ButtonState };

export const A_DEFINIR = "A definir";
export const NO_DATE = "Sin fecha";

/** "Tercera · Zona A" (a group) or "Tercera · Semifinal". */
export function matchWhere(
  categoryName: string,
  stage: { id: string; name: string } | undefined,
  zone: string | null
): string {
  const parts = [categoryName];
  if (stage && stage.id !== GROUP_STAGE) parts.push(stage.name);
  if (zone) parts.push(`Zona ${zone}`);
  else if (!stage) parts.push("Sin etapa");
  return parts.join(" · ");
}

/** "12-8, 12-10". */
export const resultText = (sets: readonly (readonly [number, number])[]) =>
  sets.map(([a, b]) => `${a}-${b}`).join(", ");

/** The filters without a day or category that has no match. */
function knownFilters(
  filters: MatchFilters,
  days: readonly string[],
  categoriesWithMatches: ReadonlySet<string>
): MatchFilters {
  return {
    ...(filters.day && days.includes(filters.day) && { day: filters.day }),
    ...(filters.categoryId &&
      categoriesWithMatches.has(filters.categoryId) && {
        categoryId: filters.categoryId,
      }),
    ...(filters.status && { status: filters.status }),
  };
}

const matchesFilter =
  (filters: MatchFilters) =>
  (match: Pick<MatchAdminEntry, "scheduledAt" | "categoryId" | "sets">) =>
    (!filters.day || dayOf(match.scheduledAt) === filters.day) &&
    (!filters.categoryId || match.categoryId === filters.categoryId) &&
    (!filters.status ||
      (filters.status === "con-resultado") === (match.sets !== null));

/**
 * The matches page's list: the filter buttons (days and categories with
 * matches, and Estado) and the filtered matches grouped by day, in date,
 * time and number order (undated last). Pure.
 */
export function matchesList(
  tournament: Pick<TournamentAdminRecord, "slug" | "status">,
  matches: readonly MatchAdminEntry[],
  categories: readonly Category[],
  stages: readonly MatchStage[],
  requested: MatchFilters,
  actions: MatchActions
): MatchesList {
  const { slug } = tournament;
  const locked =
    tournamentLock({ ...tournament, hasResults: false }) !== undefined;
  const categoryName = (id: string) =>
    categories.find(c => c.id === id)?.name ?? id;
  const ordered = [...matches].sort(
    (a, b) =>
      Number(a.scheduledAt === null) - Number(b.scheduledAt === null) ||
      (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "") ||
      a.number - b.number
  );
  const days = [
    ...new Set(ordered.flatMap(m => dayOf(m.scheduledAt) ?? [])),
  ].sort();
  const withMatches = new Set(ordered.map(m => m.categoryId));
  // A day or category with no match in the tournament (unknown, or its
  // last match moved) is ignored: the list shows Todos / Todas, selected.
  const filters = knownFilters(requested, days, withMatches);

  const toggle = (
    label: string,
    change: Partial<MatchFilters>,
    selected: boolean
  ): FilterButton => ({
    label,
    href: matchesPath(slug, { ...filters, ...change }),
    selected,
  });
  const filterGroups: FilterGroup[] = ordered.length
    ? [
        {
          name: "Día",
          buttons: [
            toggle("Todos", { day: undefined }, !filters.day),
            ...days.map(day =>
              toggle(dayButtonLabel(day), { day }, filters.day === day)
            ),
          ],
        },
        {
          name: "Categoría",
          buttons: [
            toggle("Todas", { categoryId: undefined }, !filters.categoryId),
            ...categories
              .filter(c => withMatches.has(c.id))
              .map(c =>
                toggle(
                  c.name,
                  { categoryId: c.id },
                  filters.categoryId === c.id
                )
              ),
          ],
        },
        {
          name: "Estado",
          buttons: [
            toggle("Todos", { status: undefined }, !filters.status),
            toggle(
              "Sin resultado",
              { status: "sin-resultado" },
              filters.status === "sin-resultado"
            ),
            toggle(
              "Con resultado",
              { status: "con-resultado" },
              filters.status === "con-resultado"
            ),
          ],
        },
      ]
    : [];

  const row = (match: MatchAdminEntry): MatchRowModel => {
    const sideA = match.sideA?.name ?? A_DEFINIR;
    const sideB = match.sideB?.name ?? A_DEFINIR;
    return {
      id: match.id,
      anchor: matchAnchor(match.id),
      time: timeOf(match.scheduledAt) ?? "Sin hora",
      number: match.number,
      where: matchWhere(
        categoryName(match.categoryId),
        stages.find(s => s.id === match.stageId),
        match.zone
      ),
      sideA,
      sideB,
      ...(match.sets && { result: resultText(match.sets) }),
      ...(match.note && { note: match.note }),
      editName: `partido ${match.number}`,
      edit: rowEdit(
        actions.edit,
        editMatchPath(slug, match.id, filters),
        locked
      ),
    };
  };

  const groups: MatchDayGroup[] = [];
  for (const match of ordered.filter(matchesFilter(filters))) {
    const key = dayOf(match.scheduledAt) ?? "sin-fecha";
    let group = groups.at(-1);
    if (group?.key !== key) {
      group = {
        key,
        heading: key === "sin-fecha" ? NO_DATE : dayHeading(key),
        rows: [],
      };
      groups.push(group);
    }
    group.rows.push(row(match));
  }

  return {
    add: rowEdit(actions.add, newMatchPath(slug, filters), locked),
    total: matches.length,
    filterGroups,
    groups,
    filtered: Boolean(filters.day || filters.categoryId || filters.status),
    clearHref: matchesPath(slug),
  };
}

export type MatchesPageView =
  | {
      tournament: TournamentAdminRecord;
      /** A limit on the whole tournament, shown once at the top. */
      lockNotice?: string;
      list: MatchesList;
      notice?: MatchNotice;
      /** Why the saved match shows without some filters (`movedNotes`). */
      moved?: string[];
    }
  | { failure: "load" };

/** The match actions of the panel user on this tournament, by the button rule. */
function matchActionsFor(
  panel: Panel | undefined,
  tournament: TournamentAdminRecord
): MatchActions {
  return {
    add: buttonState(permissionFor(panel, { type: "add-match" }, tournament)),
    edit: buttonState(permissionFor(panel, { type: "edit-match" }, tournament)),
  };
}

/**
 * The matches page: every match of the tournament by day, filtered by the
 * URL query. Reads the matches once (with their side names), plus the
 * categories and stages for their names.
 */
export async function matchesPage(
  options: TournamentPageOptions
): Promise<PageResult<MatchesPageView>> {
  const { panel } = options;
  if (!permissionFor(panel, { type: "view-tournaments" }).allowed) {
    return { kind: "forbidden" };
  }
  const loaded = await loadTournament(options, "matches (loading)");
  if (!loaded.found) return loaded.answer;
  const tournament = loaded.found;

  let matches: MatchAdminEntry[];
  let categories: Category[];
  let stages: MatchStage[];
  try {
    [matches, categories, stages] = await Promise.all([
      options.matches.list(tournament.slug),
      options.pairs.categories(),
      options.matches.stages(),
    ]);
  } catch (error) {
    logFailure(options.log ?? defaultLog, "matches (reading)", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }

  const query = new URL(options.request.url).searchParams;
  const lockNotice = tournamentLock(tournament);
  const notice = noticeOf(query);
  const moved = notice ? movedNotes(query, matches, categories) : [];
  return {
    kind: "render",
    status: 200,
    view: {
      tournament,
      ...(lockNotice && { lockNotice }),
      list: matchesList(
        tournament,
        matches,
        categories,
        stages,
        readMatchFilters(query),
        matchActionsFor(panel, tournament)
      ),
      ...(notice && { notice }),
      ...(moved.length && { moved }),
    },
  };
}

// ---------------------------------------------------------------- forms

/** A select option. */
export type Option = { value: string; label: string };

/**
 * What the form's inline script needs to refill the zone and side selects
 * when the category, stage or zone change: per category, its zones and its
 * pairs (with their zone). Embedded in the page as a small JSON; no
 * endpoint.
 */
export type MatchCatalog = {
  groupStage: string;
  categories: Record<
    string,
    {
      name: string;
      /** The category's pairs page, where a group gets its zones. */
      pairsHref: string;
      zones: string[];
      pairs: { value: string; label: string; zone: string | null }[];
    }
  >;
};

/** The hidden field that confirms a repeated pairing: the repeated match's id. */
export const CONFIRM_REPEAT_FIELD = "confirmarRepetido";

/**
 * The submit button that only refreshes the form for the chosen category
 * (and stage and zone), writing nothing: the way to get the right zones
 * and pairs without JavaScript.
 */
export const REFRESH_FIELD = "accion";
export const REFRESH_VALUE = "cambiar-categoria";

/**
 * A match page's view.
 * - `form`: the match form, one screen for a new match and for an edit.
 *   `zones` and `sides` follow the form's category (and, for a group
 *   match, its zone); `catalog` lets the inline script refill them. On an
 *   edit, `delete` is the delete link, or disabled with its reason when the
 *   match has a result.
 * - `refused`: the action does not apply now (a finished tournament).
 */
export type MatchPageView =
  | {
      step: "form";
      mode: "new" | "edit";
      tournament: TournamentAdminRecord;
      /** The edited match and its number, when editing. */
      matchId?: number;
      number?: number;
      /** What the form was opened on, posted back (edit only). */
      seen?: MatchSeen;
      categories: Option[];
      stages: Option[];
      /** The zones of the form's category ("Zona A"); none: no zone field. */
      zones: Option[];
      /** Whether the zone field shows: a group match of a category with zones. */
      showZone: boolean;
      /**
       * Whether the side selects and the note show. The form reveals its
       * fields step by step: first the category, stage and day and time;
       * the sides once a category is chosen (and, for a group match, a
       * zone). An edit shows everything. Hidden fields are disabled, so
       * they are never posted.
       */
      showSides: boolean;
      /** Posted back in {@link SHOWN_FIELDS}, for "Cambiar categoría". */
      shown: MatchShown;
      /**
       * A group match in a category whose pairs have no zones: the link to
       * that category's pairs, to give them a zone (A for a single group).
       */
      zonesHref?: { href: string; categoryName: string };
      sides: Option[];
      catalog: MatchCatalog;
      values: MatchFormInput;
      /** The date came from the Día filter: the time is still to choose. */
      dayFromFilter?: boolean;
      errors: MatchFieldError[];
      failure?: keyof typeof MATCH_FAILURES;
      /**
       * The same two pairs already play in this category, stage and zone:
       * nothing was written, and the page asks to confirm (`matchId` goes
       * back in {@link CONFIRM_REPEAT_FIELD}).
       */
      confirmRepeat?: { matchId: number; warning: string };
      /** The result, when the match has one. */
      result?: string;
      /**
       * Set when the match has a result: its category and sides are shown
       * fixed, with the reason under them (the button rule), and posted as
       * stored.
       */
      locked?: {
        reason: string;
        categoryId: string;
        categoryName: string;
        sideA: Option;
        sideB: Option;
      };
      delete?: RowEdit;
      /** The matches page with the filters the user came from. */
      back: string;
    }
  | { tournament: TournamentAdminRecord; refused: string; back: string }
  | { failure: "load" };

/** What the match pages read besides the tournament, in parallel. */
type MatchData = {
  matches: MatchAdminEntry[];
  categories: Category[];
  stages: MatchStage[];
  pairs: MatchPairOption[];
};

async function loadMatchData(
  options: TournamentPageOptions,
  slug: string
): Promise<MatchData> {
  const [matches, categories, stages, pairs] = await Promise.all([
    options.matches.list(slug),
    options.pairs.categories(),
    options.matches.stages(),
    options.matches.pairOptions(slug),
  ]);
  return { matches, categories, stages, pairs };
}

/** The common start of a match page: permission, tournament, refusal, data. */
async function startMatchPage(
  options: TournamentPageOptions,
  type: "add-match" | "edit-match",
  back: (tournament: TournamentAdminRecord) => string
): Promise<
  | { done: PageResult<MatchPageView> }
  | { done?: undefined; tournament: TournamentAdminRecord; data: MatchData }
> {
  // Refused before anything is read when the role can never do it.
  const role = permissionFor(options.panel, { type: "view-tournaments" });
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
        view: {
          tournament,
          refused: permission.reason,
          back: back(tournament),
        },
      },
    };
  }

  try {
    return { tournament, data: await loadMatchData(options, tournament.slug) };
  } catch (error) {
    logFailure(options.log ?? defaultLog, `${type} (reading)`, error);
    return { done: { kind: "render", status: 503, view: { failure: "load" } } };
  }
}

/** Today in Mendoza for this request: injected by tests, else the clock. */
const todayOf = (options: TournamentPageOptions) =>
  options.today ?? mendozaToday();

const stateOf = (
  options: TournamentPageOptions,
  data: MatchData,
  editing?: MatchAdminEntry
): MatchState => ({
  categories: data.categories,
  stages: data.stages,
  pairs: data.pairs,
  today: todayOf(options),
  // By id, so with two clashes the message always names the same match.
  timetable: data.matches
    .map(match => slotOf(match, data.categories))
    .sort((a, b) => a.id - b.id),
  ...(editing && {
    editing: {
      id: editing.id,
      hasResult: editing.sets !== null,
      categoryId: editing.categoryId,
      sideA: editing.sideA?.pairId ?? null,
      sideB: editing.sideB?.pairId ?? null,
      scheduledAt: editing.scheduledAt,
    },
  }),
});

/**
 * A stored match as the same-time check sees it, named for its message:
 * "Tercera · Ana Díaz / Beto Paz vs A definir". The check reuses the
 * matches the page already read (no extra query).
 */
const slotOf = (
  match: MatchAdminEntry,
  categories: readonly Category[]
): MatchSlot => ({
  id: match.id,
  scheduledAt: match.scheduledAt,
  label: `${categories.find(c => c.id === match.categoryId)?.name ?? match.categoryId} · ${match.sideA?.name ?? A_DEFINIR} vs ${match.sideB?.name ?? A_DEFINIR}`,
});

/** A stored match as the repeated-pairing check sees it. */
const pairingOf = (match: MatchAdminEntry): MatchPairing => ({
  id: match.id,
  categoryId: match.categoryId,
  stageId: match.stageId,
  zone: match.zone,
  sideA: match.sideA?.pairId ?? null,
  sideB: match.sideB?.pairId ?? null,
});

/**
 * What an edit or delete form saw of its match, posted back in hidden
 * fields: the write holds only while the match still has all three
 * (`MatchGuard`). `updatedAt` is empty for an imported match. The number is
 * internal (never in the form), but a reused id gets the same number again,
 * so it is no proof on its own.
 */
export type MatchSeen = { version: number; updatedAt: string; number: number };

/** The hidden fields that carry {@link MatchSeen}. */
export const SEEN_FIELDS = {
  version: "seenVersion",
  updatedAt: "seenUpdatedAt",
  number: "seenNumber",
} as const;

const seenOf = (match: MatchAdminEntry): MatchSeen => ({
  version: match.version,
  updatedAt: match.updatedAt ?? "",
  number: match.number,
});

const sameSeen = (seen: MatchSeen | undefined, match: MatchAdminEntry) => {
  const now = seenOf(match);
  return (
    seen !== undefined &&
    seen.version === now.version &&
    seen.updatedAt === now.updatedAt &&
    seen.number === now.number
  );
};

const guardOf = (seen: MatchSeen): MatchGuard => ({
  expectedVersion: seen.version,
  expectedUpdatedAt: seen.updatedAt || null,
  expectedNumber: seen.number,
});

const stageOptions = (stages: readonly MatchStage[]): Option[] =>
  stages.map(stage => ({ value: stage.id, label: stage.name }));

const zoneLabel = (zone: string) => `Zona ${zone}`;

/**
 * The zone that narrows the side selects: the typed one, for a group match
 * of a category that has it; else none (every pair of the category).
 */
function formZone(
  values: MatchFormInput,
  pairs: readonly MatchPairOption[]
): string | null {
  if (values.stageId.trim() !== GROUP_STAGE) return null;
  const zone = cleanZone(values.zone);
  return zone !== null &&
    zonesOf(pairs, values.categoryId.trim()).includes(zone)
    ? zone
    : null;
}

/**
 * The side select: "A definir", then the category's pairs by name (only
 * those of `zone`, for a group match). A chosen pair outside them (the
 * category or zone changed, or a crafted post) is still offered, named with
 * its category or zone, so the form shows what was chosen next to its
 * error.
 */
export function sideOptions(
  pairs: readonly MatchPairOption[],
  categoryId: string,
  zone: string | null,
  chosen: readonly string[] = [],
  categories: readonly Category[] = []
): Option[] {
  const categoryName = (id: string) =>
    categories.find(c => c.id === id)?.name ?? id;
  const offered = (pair: MatchPairOption) =>
    pair.categoryId === categoryId && (zone === null || pair.zone === zone);
  return [
    { value: "", label: A_DEFINIR },
    ...pairs
      .filter(pair => offered(pair) || chosen.includes(String(pair.id)))
      .map(pair => ({
        value: String(pair.id),
        label: offered(pair)
          ? pair.name
          : pair.categoryId !== categoryId
            ? `${pair.name} (${categoryName(pair.categoryId)})`
            : `${pair.name} (${pair.zone ? zoneLabel(pair.zone) : "sin zona"})`,
      })),
  ];
}

/** The catalog of the form's inline script. Pure. */
export function matchCatalog(
  slug: string,
  categories: readonly Category[],
  pairs: readonly MatchPairOption[]
): MatchCatalog {
  return {
    groupStage: GROUP_STAGE,
    categories: Object.fromEntries(
      categories.map(category => [
        category.id,
        {
          name: category.name,
          pairsHref: tournamentCategoryPath(slug, category.id),
          zones: zonesOf(pairs, category.id),
          pairs: pairs
            .filter(pair => pair.categoryId === category.id)
            .map(pair => ({
              value: String(pair.id),
              label: pair.name,
              zone: pair.zone,
            })),
        },
      ])
    ),
  };
}

/**
 * "Ya hay un Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil en Grupo A.
 * ¿Lo agregás igual?"
 */
export function repeatWarning(
  repeated: MatchPairing,
  data: Pick<MatchData, "pairs" | "stages">,
  mode: "new" | "edit"
): string {
  const name = (id: number | null) =>
    data.pairs.find(pair => pair.id === id)?.name ?? A_DEFINIR;
  const stage =
    data.stages.find(s => s.id === repeated.stageId)?.name ?? repeated.stageId;
  const where = repeated.zone ? `${stage} ${repeated.zone}` : stage;
  return `Ya hay un ${name(repeated.sideA)} vs ${name(repeated.sideB)} en ${where}. ${
    mode === "new" ? "¿Lo agregás igual?" : "¿Lo guardás igual?"
  }`;
}

type MatchPost = {
  values: MatchFormInput;
  seen: MatchSeen | undefined;
  /** The repeated match id the user confirmed, if any. */
  confirmedRepeat: number | undefined;
  /** "Cambiar categoría": refresh the form, write nothing. */
  refresh: boolean;
  /** The category and zone the form was drawn with. */
  shown: MatchShown;
};

const readMatchPost = async (request: Request): Promise<MatchPost> => {
  const field = await readForm(request);
  const values = Object.fromEntries(
    MATCH_FIELDS.map(name => [name, field(name)])
  ) as MatchFormInput;
  const whole = /^[0-9]{1,9}$/;
  const version = field(SEEN_FIELDS.version);
  const number = field(SEEN_FIELDS.number);
  const confirmed = field(CONFIRM_REPEAT_FIELD);
  return {
    values,
    seen:
      whole.test(version) && whole.test(number)
        ? {
            version: Number(version),
            updatedAt: field(SEEN_FIELDS.updatedAt),
            number: Number(number),
          }
        : undefined,
    confirmedRepeat: whole.test(confirmed) ? Number(confirmed) : undefined,
    refresh: field(REFRESH_FIELD) === REFRESH_VALUE,
    // Missing (a hand-made post) reads as drawn with nothing chosen.
    shown: {
      categoryId: field(SHOWN_FIELDS.categoryId).trim(),
      zone: field(SHOWN_FIELDS.zone).trim(),
    },
  };
};

/**
 * The plain messages for a write the store refused: the same checks run
 * again against the pairs as stored now (someone saved in between), or
 * none, and the page shows the generic conflict message. Only on this rare
 * path.
 */
async function conflictErrors(
  options: TournamentPageOptions,
  tournament: TournamentAdminRecord,
  data: MatchData,
  values: MatchFormInput,
  editingId?: number
): Promise<MatchFieldError[]> {
  try {
    const [matches, pairs] = await Promise.all([
      options.matches.list(tournament.slug),
      options.matches.pairOptions(tournament.slug),
    ]);
    const check = checkMatch(
      values,
      stateOf(
        options,
        { ...data, matches, pairs },
        matches.find(match => match.id === editingId)
      )
    );
    return check.ok ? [] : check.errors;
  } catch {
    return [];
  }
}

/**
 * The category and zone the form was drawn with, posted back in hidden
 * fields, so "Cambiar categoría" knows what changed.
 */
export const SHOWN_FIELDS = {
  categoryId: "shownCategoryId",
  zone: "shownZone",
} as const;

export type MatchShown = { categoryId: string; zone: string };

/** The category and zone that narrow the side selects, as drawn. */
export const shownOf = (
  values: MatchFormInput,
  pairs: readonly MatchPairOption[]
): MatchShown => ({
  categoryId: values.categoryId.trim(),
  zone: formZone(values, pairs) ?? "",
});

/**
 * "Cambiar categoría" (no JavaScript), with the same rule as the inline
 * script: a new category or zone clears both sides, so a pair that no
 * longer belongs never stays chosen; a zone that no longer fits goes back
 * to empty; a new stage keeps the sides that still fit.
 */
export function fitToChoice(
  values: MatchFormInput,
  pairs: readonly MatchPairOption[],
  shown: MatchShown
): MatchFormInput {
  const categoryId = values.categoryId.trim();
  const group = values.stageId.trim() === GROUP_STAGE;
  const zone = formZone(values, pairs);
  const now = shownOf(values, pairs);
  // A zone change only counts for a group match: leaving the group stage
  // keeps the pairs that still fit, as a stage change does in the script.
  const changed =
    shown.categoryId !== now.categoryId || (group && shown.zone !== now.zone);
  const fits = (side: string) =>
    !changed &&
    pairs.some(
      pair =>
        String(pair.id) === side.trim() &&
        pair.categoryId === categoryId &&
        (!group || zone === null || pair.zone === zone)
    )
      ? side
      : "";
  return {
    ...values,
    zone: group && zone !== null ? values.zone : "",
    sideA: fits(values.sideA),
    sideB: fits(values.sideB),
  };
}

/**
 * Which steps of the form show, the same rule as the inline script's
 * `refillPlan`: the zone for a group match of a category with zones; the
 * sides (and the note) once a category is chosen and, for a group match, a
 * zone; on an edit, or while a side is chosen, always. Pure.
 */
export function formSteps(
  values: MatchFormInput,
  categories: readonly Category[],
  pairs: readonly MatchPairOption[],
  mode: "new" | "edit"
): { showZone: boolean; showSides: boolean } {
  const categoryId = values.categoryId.trim();
  const known = categories.some(c => c.id === categoryId);
  const group = values.stageId.trim() === GROUP_STAGE;
  return {
    showZone: known && group && zonesOf(pairs, categoryId).length > 0,
    showSides:
      mode === "edit" ||
      values.sideA.trim() !== "" ||
      values.sideB.trim() !== "" ||
      (known && (!group || formZone(values, pairs) !== null)),
  };
}

/** The parts of the form view that follow what is typed. */
function formParts(
  tournament: TournamentAdminRecord,
  data: MatchData,
  values: MatchFormInput,
  mode: "new" | "edit"
): Pick<
  Extract<MatchPageView, { step: "form" }>,
  | "categories"
  | "stages"
  | "zones"
  | "showZone"
  | "showSides"
  | "shown"
  | "zonesHref"
  | "sides"
  | "catalog"
> {
  const categoryId = values.categoryId.trim();
  const stageId = values.stageId.trim();
  const zones = zonesOf(data.pairs, categoryId);
  const category = data.categories.find(c => c.id === categoryId);
  const group = stageId === GROUP_STAGE;
  const zone = formZone(values, data.pairs);
  return {
    ...(category &&
      group &&
      zones.length === 0 && {
        zonesHref: {
          href: tournamentCategoryPath(tournament.slug, category.id),
          categoryName: category.name,
        },
      }),
    categories: data.categories.map(c => ({ value: c.id, label: c.name })),
    stages: stageOptions(data.stages),
    zones: zones.map(zone => ({ value: zone, label: zoneLabel(zone) })),
    // A chosen side always shows, next to its error: never dropped unseen.
    ...formSteps(values, data.categories, data.pairs, mode),
    shown: shownOf(values, data.pairs),
    sides: sideOptions(
      data.pairs,
      categoryId,
      zone,
      [values.sideA, values.sideB],
      data.categories
    ),
    catalog: matchCatalog(tournament.slug, data.categories, data.pairs),
  };
}

/** The date a new match starts with: the Día filter's day, at 00:00. */
const filterStart = (day: string) => `${day}T00:00`;

/**
 * "Agregar partido": one screen. The form opens with the filtered category
 * (if any) and the filtered day (with the time still to choose); the zone
 * and side selects follow the category, stage and zone (the inline script,
 * or "Cambiar categoría" without JavaScript). On POST, checks the match,
 * asks to confirm a repeated pairing, adds it (the store gives it the next
 * number), then goes back to the filtered list at the new match.
 */
export async function newMatchPage(
  options: TournamentPageOptions
): Promise<PageResult<MatchPageView>> {
  const { request, log = defaultLog } = options;
  const filters = readMatchFilters(new URL(request.url).searchParams);
  const back = (t: TournamentAdminRecord) => matchesPath(t.slug, filters);
  const start = await startMatchPage(options, "add-match", back);
  if (start.done) return start.done;
  const { tournament, data } = start;
  const slug = tournament.slug;

  const posted = isPost(request) ? await readMatchPost(request) : undefined;
  const values: MatchFormInput = posted
    ? posted.refresh
      ? fitToChoice(posted.values, data.pairs, posted.shown)
      : posted.values
    : {
        categoryId: data.categories.some(c => c.id === filters.categoryId)
          ? (filters.categoryId ?? "")
          : "",
        stageId: "",
        zone: "",
        scheduledAt: filters.day ? filterStart(filters.day) : "",
        sideA: "",
        sideB: "",
        note: "",
      };
  const dayFromFilter =
    filters.day !== undefined &&
    values.scheduledAt.trim() === filterStart(filters.day);

  const render = (
    status: number,
    errors: MatchFieldError[],
    failure?: keyof typeof MATCH_FAILURES,
    confirmRepeat?: { matchId: number; warning: string }
  ): PageResult<MatchPageView> => ({
    kind: "render",
    status,
    view: {
      step: "form",
      mode: "new",
      tournament,
      ...formParts(tournament, data, values, "new"),
      values,
      ...(dayFromFilter && { dayFromFilter }),
      errors,
      failure,
      ...(confirmRepeat && { confirmRepeat }),
      back: back(tournament),
    },
  });
  if (!posted || posted.refresh) return render(200, []);

  const check = checkMatch(values, stateOf(options, data));
  const errors = check.ok ? [] : [...check.errors];
  // The Día filter's day came with 00:00 only to start from: untouched, the
  // time was never chosen.
  if (dayFromFilter && !errors.some(e => e.field === "scheduledAt"))
    errors.push({ field: "scheduledAt", message: MATCH_MESSAGES.timeRequired });
  if (!check.ok || errors.length) return render(422, sortErrors(errors));

  const repeated = repeatedPairing(check.value, data.matches.map(pairingOf));
  if (repeated && posted.confirmedRepeat !== repeated.id)
    return render(409, [], undefined, {
      matchId: repeated.id,
      warning: repeatWarning(repeated, data, "new"),
    });

  let outcome: Awaited<ReturnType<typeof options.matches.create>>;
  try {
    outcome = await options.matches.create({
      tournamentSlug: slug,
      ...check.value,
      updatedBy: options.panel?.user.id ?? "",
    });
  } catch (error) {
    logFailure(log, "add match", error);
    return render(503, [], "save");
  }
  if (outcome === "not-editable") return render(409, [], "changed");
  if (outcome === "conflict") {
    const errors = await conflictErrors(options, tournament, data, values);
    return render(409, errors, errors.length ? undefined : "conflict");
  }
  return {
    kind: "redirect",
    location: returnToMatches(slug, filters, "added", {
      id: outcome.created,
      scheduledAt: check.value.scheduledAt,
      categoryId: check.value.categoryId,
      sets: null,
    }),
  };
}

/** Errors in form order. */
const sortErrors = (errors: MatchFieldError[]) =>
  errors.sort(
    (a, b) => MATCH_FIELDS.indexOf(a.field) - MATCH_FIELDS.indexOf(b.field)
  );

/** The match of the URL among the tournament's matches, if any. */
const matchOf = (options: TournamentPageOptions, data: MatchData) => {
  const id = /^[1-9][0-9]{0,15}$/.test(options.matchId ?? "")
    ? Number(options.matchId)
    : undefined;
  return data.matches.find(match => match.id === id);
};

/** A stored match as the form shows it. */
const formValuesOf = (match: MatchAdminEntry): MatchFormInput => ({
  categoryId: match.categoryId,
  stageId: match.stageId,
  zone: match.zone ?? "",
  scheduledAt: match.scheduledAt ?? "",
  sideA: match.sideA ? String(match.sideA.pairId) : "",
  sideB: match.sideB ? String(match.sideB.pairId) : "",
  note: match.note ?? "",
});

/**
 * A match's form: the same screen as a new match. A side can be filled or
 * changed while the match has no result; with one, the category and both
 * sides are fixed. A past date may stay; a new one may not be past. New
 * sides that repeat another match's pairing ask to confirm. The form
 * carries what it saw of the match (`MatchSeen`): a save after someone
 * else changed it (or loaded its result), or after its id went to a new
 * match, writes nothing. The delete link sits at the bottom, disabled with
 * its reason when the match has a result.
 */
export async function editMatchPage(
  options: TournamentPageOptions
): Promise<PageResult<MatchPageView>> {
  const { request, panel, log = defaultLog } = options;
  const filters = readMatchFilters(new URL(request.url).searchParams);
  const back = (t: TournamentAdminRecord) => matchesPath(t.slug, filters);
  const start = await startMatchPage(options, "edit-match", back);
  if (start.done) return start.done;
  const { tournament, data } = start;
  const slug = tournament.slug;

  const match = matchOf(options, data);
  if (!match) return { kind: "not-found" };
  const hasResult = match.sets !== null;

  const posted = isPost(request) ? await readMatchPost(request) : undefined;
  const values = posted
    ? posted.refresh
      ? fitToChoice(posted.values, data.pairs, posted.shown)
      : posted.values
    : formValuesOf(match);
  const deleteState = buttonState(
    permissionFor(panel, { type: "delete-match" }, tournament, { hasResult })
  );
  const seen = posted ? posted.seen : seenOf(match);
  const pairOption = (side: MatchAdminEntry["sideA"]): Option =>
    side
      ? { value: String(side.pairId), label: side.name }
      : { value: "", label: A_DEFINIR };
  const locked = hasResult
    ? {
        reason: MATCH_MESSAGES.sidesLocked,
        categoryId: match.categoryId,
        categoryName:
          data.categories.find(c => c.id === match.categoryId)?.name ??
          match.categoryId,
        sideA: pairOption(match.sideA),
        sideB: pairOption(match.sideB),
      }
    : undefined;

  const render = (
    status: number,
    errors: MatchFieldError[],
    failure?: keyof typeof MATCH_FAILURES,
    confirmRepeat?: { matchId: number; warning: string }
  ): PageResult<MatchPageView> => ({
    kind: "render",
    status,
    view: {
      step: "form",
      mode: "edit",
      tournament,
      matchId: match.id,
      number: match.number,
      ...(seen && { seen }),
      ...formParts(tournament, data, values, "edit"),
      values,
      errors,
      failure,
      ...(confirmRepeat && { confirmRepeat }),
      ...(match.sets && { result: resultText(match.sets) }),
      ...(locked && { locked }),
      delete: rowEdit(
        deleteState,
        deleteMatchPath(slug, match.id, filters),
        false
      ),
      back: back(tournament),
    },
  });
  if (!posted || posted.refresh) return render(200, []);

  // Someone changed the match since this form was opened, or the id now
  // belongs to another match (a deleted newest id is reused): write nothing.
  if (!sameSeen(posted.seen, match)) return render(409, [], "changed");

  const check = checkMatch(values, stateOf(options, data, match));
  if (!check.ok) return render(422, check.errors);

  const stored = pairingOf(match);
  const repeated = repeatedPairing(
    check.value,
    data.matches.map(pairingOf),
    stored
  );
  if (repeated && posted.confirmedRepeat !== repeated.id)
    return render(409, [], undefined, {
      matchId: repeated.id,
      warning: repeatWarning(repeated, data, "edit"),
    });

  let outcome: "updated" | "conflict" | "not-editable";
  try {
    outcome = await options.matches.update({
      tournamentSlug: slug,
      id: match.id,
      ...guardOf(seenOf(match)),
      ...check.value,
      updatedBy: panel?.user.id ?? "",
    });
  } catch (error) {
    logFailure(log, "edit match", error);
    return render(503, [], "save");
  }
  if (outcome === "not-editable") return render(409, [], "changed");
  if (outcome === "conflict") {
    const errors = await conflictErrors(
      options,
      tournament,
      data,
      values,
      match.id
    );
    return render(409, errors, errors.length ? undefined : "conflict");
  }
  return {
    kind: "redirect",
    location: returnToMatches(slug, filters, "saved", {
      id: match.id,
      scheduledAt: check.value.scheduledAt,
      categoryId: check.value.categoryId,
      sets: match.sets,
    }),
  };
}

/** The delete confirmation's view. */
export type DeleteMatchView =
  | {
      tournament: TournamentAdminRecord;
      match: MatchRowModel;
      seen: MatchSeen;
      /** Back to the match's form, with the filters. */
      cancel: string;
      failure?: "notDeleted" | "deleteFailed";
    }
  | { tournament: TournamentAdminRecord; refused: string; back: string }
  | { failure: "load" };

/**
 * "Borrar partido": a confirmation, then the delete. Only a match without a
 * result (`can`, and again in the statement); a match with a result is
 * never deleted. Goes back to the filtered list.
 */
export async function deleteMatchPage(
  options: TournamentPageOptions
): Promise<PageResult<DeleteMatchView>> {
  const { request, panel, log = defaultLog } = options;
  if (!permissionFor(panel, { type: "view-tournaments" }).allowed) {
    return { kind: "forbidden" };
  }
  const filters = readMatchFilters(new URL(request.url).searchParams);
  const loaded = await loadTournament(options, "delete match (loading)");
  if (!loaded.found) return loaded.answer;
  const tournament = loaded.found;
  const slug = tournament.slug;

  let data: MatchData;
  try {
    data = await loadMatchData(options, slug);
  } catch (error) {
    logFailure(log, "delete match (reading)", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }
  const match = matchOf(options, data);
  if (!match) return { kind: "not-found" };

  const permission = permissionFor(
    panel,
    { type: "delete-match" },
    tournament,
    {
      hasResult: match.sets !== null,
    }
  );
  if (!permission.allowed) {
    if (permission.kind === "never") return { kind: "forbidden" };
    return {
      kind: "render",
      status: 409,
      view: {
        tournament,
        refused: permission.reason,
        back: matchesPath(slug, filters),
      },
    };
  }

  const row = matchesList(
    tournament,
    [match],
    data.categories,
    data.stages,
    {},
    { add: { state: "hidden" }, edit: { state: "hidden" } }
  ).groups[0].rows[0];
  const render = (
    status: number,
    failure?: "notDeleted" | "deleteFailed"
  ): PageResult<DeleteMatchView> => ({
    kind: "render",
    status,
    view: {
      tournament,
      match: row,
      seen: seenOf(match),
      cancel: editMatchPath(slug, match.id, filters),
      failure,
    },
  });
  if (!isPost(request)) return render(200);

  const posted = await readMatchPost(request);
  if (!sameSeen(posted.seen, match)) return render(409, "notDeleted");
  let outcome: "deleted" | "not-deletable";
  try {
    outcome = await options.matches.delete({
      tournamentSlug: slug,
      id: match.id,
      ...guardOf(seenOf(match)),
    });
  } catch (error) {
    logFailure(log, "delete match", error);
    return render(503, "deleteFailed");
  }
  if (outcome === "not-deletable") return render(409, "notDeleted");
  return {
    kind: "redirect",
    location: returnToMatches(slug, filters, "deleted"),
  };
}

/** The form fields' ids, for the error summary. */
export const MATCH_FIELD_IDS: Record<MatchField, string> = {
  categoryId: "field-categoryId",
  stageId: "field-stageId",
  zone: "field-zone",
  scheduledAt: "field-scheduledAt",
  sideA: "field-sideA",
  sideB: "field-sideB",
  note: "field-note",
};
