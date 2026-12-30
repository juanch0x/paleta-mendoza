import { forgottenMatches, hasResult } from "../../domain/forgotten-matches";
import {
  dayButtonLabel,
  dayChipParts,
  dayHeading,
  dayOf,
  isRealDay,
  mendozaNow,
  mendozaToday,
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
import {
  invertSets,
  replacementWarning,
  setWinner,
  sideChange,
} from "../../domain/finished-tournament";
import { cleanZone } from "../../domain/pair-validation";
import { forKind } from "../../domain/tournament-kind";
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
  finishedNote,
  tournamentLock,
  type ButtonState,
  type PanelRole,
} from "../access/permissions";
import { checkFinishedChange } from "./finished-edit";
import { rowEdit, type RowEdit } from "./editable-row";
import {
  A_DEFINIR,
  matchAnchor,
  matchRow,
  resultText,
  type MatchRowModel,
} from "./match-row";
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
  type PlayPageOptions,
  type TournamentRef,
  kindOf,
} from "./tournaments";

// The matches of a tournament (issue 23). Matches are not per category: one
// page lists every match of the tournament by date and time, grouped by
// day, with filters (a day strip, Categoría, "Falta resultado") kept in the
// URL query so they work without JavaScript and combine. The page reads the
// tournament's matches once, with their side names, and builds both the
// filter bar and the list from that read. Every link out of the list (add,
// edit) carries the filters, and every save comes back to the same filtered
// list, at the saved match (`#partido-<id>`); issue 24 hangs the result form
// on the same rows and the same return. Every check is a pure function of
// src/domain/match-validation.ts; the store repeats the rules as its last
// guard, and a store refusal is shown as a plain message, never as a raw
// error. Only the admin until issue 26.

// ---------------------------------------------------------------- filters

/** The `dia` value for "Todos": every day, even when the default is today. */
export const ALL_DAYS = "todos";

/** The filters of the matches page, as the URL query carries them. */
export type MatchFilters = {
  /**
   * `YYYY-MM-DD`, or {@link ALL_DAYS}. Absent: the default day (today, in a
   * tournament in progress with matches today; else every day).
   */
  day?: string;
  categoryId?: string;
  /** "Falta resultado": only the forgotten matches (`forgottenMatches`). */
  missing?: boolean;
};

/** The query keys of the filters (Spanish, like the paths). */
export const FILTER_KEYS = {
  day: "dia",
  categoryId: "categoria",
  missing: "falta",
} as const;
const MISSING_ON = "si";
/**
 * The removed Estado filter. Old links and open forms still carry it:
 * `sin-resultado` (the old way to find the matches to load) turns "Falta
 * resultado" on; any other value is ignored.
 */
const LEGACY_STATUS_KEY = "estado";
const LEGACY_MISSING = "sin-resultado";

/** The filters in a URL query; a malformed value is ignored. */
export function readMatchFilters(query: URLSearchParams): MatchFilters {
  const day = query.get(FILTER_KEYS.day)?.trim() ?? "";
  const categoryId = query.get(FILTER_KEYS.categoryId)?.trim() ?? "";
  const missing =
    query.get(FILTER_KEYS.missing)?.trim() === MISSING_ON ||
    query.get(LEGACY_STATUS_KEY)?.trim() === LEGACY_MISSING;
  return {
    ...((isRealDay(day) || day === ALL_DAYS) && { day }),
    ...(/^[a-z0-9-]{1,40}$/.test(categoryId) && { categoryId }),
    ...(missing && { missing }),
  };
}

/** The Día filter's calendar day, if it names one (not "Todos"). */
export const filterDay = (filters: MatchFilters) =>
  filters.day && filters.day !== ALL_DAYS ? filters.day : undefined;

/**
 * The filters as a query string (`?dia=…&categoria=…&falta=si`, always in
 * that order), with `extra` pairs after them; empty when there is nothing.
 */
export function filterQuery(
  filters: MatchFilters,
  extra: Record<string, string> = {}
): string {
  const query = new URLSearchParams();
  if (filters.day) query.set(FILTER_KEYS.day, filters.day);
  if (filters.categoryId) query.set(FILTER_KEYS.categoryId, filters.categoryId);
  if (filters.missing) query.set(FILTER_KEYS.missing, MISSING_ON);
  for (const [key, value] of Object.entries(extra)) query.set(key, value);
  const text = query.toString();
  return text ? `?${text}` : "";
}

/**
 * The day the page opens on when the URL names none: today (Mendoza), when
 * the tournament is in progress and has matches today; otherwise every day
 * (`undefined`). Pure.
 */
export function defaultDay(
  status: TournamentAdminRecord["status"],
  days: readonly string[],
  today: string
): string | undefined {
  return status === "in_progress" && days.includes(today) ? today : undefined;
}

// ---------------------------------------------------------------- paths

export const matchesPath = (slug: TournamentRef, filters: MatchFilters = {}) =>
  `${tournamentPath(slug)}/partidos${filterQuery(filters)}`;
export const newMatchPath = (slug: TournamentRef, filters: MatchFilters = {}) =>
  `${tournamentPath(slug)}/partidos/nuevo${filterQuery(filters)}`;
export const editMatchPath = (
  slug: TournamentRef,
  id: number | string,
  filters: MatchFilters = {}
) =>
  `${tournamentPath(slug)}/partidos/${encodeURIComponent(String(id))}${filterQuery(filters)}`;
export const deleteMatchPath = (
  slug: TournamentRef,
  id: number | string,
  filters: MatchFilters = {}
) =>
  `${tournamentPath(slug)}/partidos/${encodeURIComponent(String(id))}/borrar${filterQuery(filters)}`;
/** A match's result screen (issue 24): where its card leads. */
export const resultPath = (
  slug: TournamentRef,
  id: number | string,
  filters: MatchFilters = {}
) =>
  `${tournamentPath(slug)}/partidos/${encodeURIComponent(String(id))}/resultado${filterQuery(filters)}`;

/** The anchor of a match's row on the matches page. */
export { matchAnchor };

/**
 * What the matches page confirms after a write. After a result:
 * `result-saved` (positioned at the next match to load), `result-last`
 * (none left after it in the list) or `result-cleared`.
 */
export type MatchNotice =
  | "added"
  | "saved"
  | "saved-swapped"
  | "deleted"
  | "result-saved"
  | "result-last"
  | "result-cleared";
export const NOTICE_PARAM = "partido";
export const NOTICE_VALUES: Record<MatchNotice, string> = {
  added: "agregado",
  saved: "guardado",
  "saved-swapped": "guardado-invertido",
  deleted: "borrado",
  "result-saved": "resultado",
  "result-last": "resultado-ultimo",
  "result-cleared": "resultado-borrado",
};

/** The notice's title on the matches page (and in the dialog's answer). */
export const MATCH_NOTICE_TITLES: Record<MatchNotice, string> = {
  added: "Se agregó el partido",
  saved: "Se guardaron los cambios del partido",
  "saved-swapped":
    "Se guardaron los cambios del partido. Las parejas cambiaron de lado y el resultado se dio vuelta con ellas: gana la misma pareja.",
  deleted: "Se borró el partido",
  "result-saved": "Se guardó el resultado",
  // Only about what comes after (the save may have marked earlier matches),
  // and "listos": one still without both pairs cannot take a result.
  "result-last":
    "Se guardó el resultado. Más abajo en la lista no hay partidos listos para cargar.",
  "result-cleared": "Se borró el resultado",
};

/** A filter, by its field in {@link MatchFilters}. */
export type FilterName = keyof MatchFilters;
const FILTER_NAMES: readonly FilterName[] = ["day", "categoryId", "missing"];

/** The query keys of the filters a save dropped, and of the saved match. */
const DROPPED_PARAM = "fuera";
const SAVED_PARAM = "cual";

/** The match as the filters see it. */
type FilteredFacts = Pick<
  MatchAdminEntry,
  "id" | "scheduledAt" | "categoryId" | "sets"
>;

/**
 * The ids of the matches missing their result: `forgottenMatches` over every
 * match of the tournament. Whoever reads the matches computes it once and
 * hands it on, so the cards, the day strip, the toggle and the return after
 * a save agree.
 */
export type Forgotten = ReadonlySet<number>;

/**
 * Whether `match` passes the filters. "Todos" (or no day) keeps every day,
 * undated matches included; a calendar day keeps only that day's matches.
 * "Falta resultado" keeps the `forgotten` ones.
 */
export const matchesFilter =
  (filters: MatchFilters, forgotten: Forgotten) => (match: FilteredFacts) => {
    const day = filterDay(filters);
    return (
      (!day || dayOf(match.scheduledAt) === day) &&
      (!filters.categoryId || match.categoryId === filters.categoryId) &&
      (!filters.missing || forgotten.has(match.id))
    );
  };

/**
 * The filters that would hide `match` (its day, category or missing result
 * no longer matches them). Pure.
 */
export function hidingFilters(
  filters: MatchFilters,
  match: FilteredFacts,
  forgotten: Forgotten
): FilterName[] {
  return FILTER_NAMES.filter(
    name =>
      filters[name] !== undefined &&
      !matchesFilter({ [name]: filters[name] }, forgotten)(match)
  );
}

/** A saved match, and the tournament's forgotten matches after the save. */
export type SavedMatch = { match: FilteredFacts; forgotten: Forgotten };

/**
 * Back to the matches page with the same filters, with a notice and, for a
 * match still there, positioned at its row. When the saved match no longer
 * passes a filter (it moved to another day or category, it no longer misses
 * its result, or a new one was created outside the filters), only those
 * filters are dropped, so its row is shown, and the page says why (`fuera`
 * and `cual` in the query). A dropped day becomes "Todos" (`dia=todos`),
 * never no day, which could fall back to today and hide the match again.
 */
export function returnToMatches(
  slug: TournamentRef,
  filters: MatchFilters,
  notice: MatchNotice,
  saved?: SavedMatch
): string {
  const dropped = saved
    ? hidingFilters(filters, saved.match, saved.forgotten)
    : [];
  const kept = { ...filters };
  for (const name of dropped) delete kept[name];
  if (dropped.includes("day")) kept.day = ALL_DAYS;
  return `${tournamentPath(slug)}/partidos${filterQuery(kept, {
    [NOTICE_PARAM]: NOTICE_VALUES[notice],
    ...(dropped.length && {
      [DROPPED_PARAM]: dropped.map(name => FILTER_KEYS[name]).join(","),
      [SAVED_PARAM]: String(saved?.match.id),
    }),
  })}${saved ? `#${matchAnchor(saved.match.id)}` : ""}`;
}

/**
 * Why the saved match is shown without some filters: one sentence per
 * dropped filter ("El partido pasó al domingo 14 de febrero.", "Se guardó
 * en Segunda.", "El partido ya tiene resultado."), then that the filters
 * were taken off. A match without a result that is not forgotten may well
 * have been played, so the note only says that the filter leaves it out.
 * `matches` is every match of the tournament. Pure.
 */
export function movedNotes(
  query: URLSearchParams,
  matches: readonly MatchAdminEntry[],
  categories: readonly Category[],
  forgotten: Forgotten
): string[] {
  const keys = (query.get(DROPPED_PARAM) ?? "").split(",");
  const dropped = FILTER_NAMES.filter(name => keys.includes(FILTER_KEYS[name]));
  const match = matches.find(m => String(m.id) === query.get(SAVED_PARAM));
  if (!match || dropped.length === 0) return [];
  const notes = dropped.flatMap(name => {
    if (name === "day") {
      const day = dayOf(match.scheduledAt);
      return day
        ? `El partido pasó al ${dayHeading(day).replace(/^./, c => c.toLowerCase())}.`
        : "El partido quedó sin fecha.";
    }
    if (name === "categoryId")
      return `Se guardó en ${categories.find(c => c.id === match.categoryId)?.name ?? match.categoryId}.`;
    if (forgotten.has(match.id)) return [];
    return hasResult(match)
      ? "El partido ya tiene resultado."
      : "Por ahora, el partido no aparece en «Falta resultado».";
  });
  if (notes.length === 0) return [];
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
  slug: TournamentRef,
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

export type { MatchRowModel };

/** One day of the list. */
export type MatchDayGroup = {
  /** `YYYY-MM-DD`, or `sin-fecha`. */
  key: string;
  /** "Sábado 13 de febrero", or "Sin fecha". */
  heading: string;
  rows: MatchRowModel[];
};

/** "Todos", pinned at the left of the day strip. */
export type AllDaysChip = { href: string; selected: boolean };

/** One day with matches, as a chip of the day strip. */
export type DayChip = {
  /** `YYYY-MM-DD`. */
  day: string;
  /** "Mié". */
  weekday: string;
  /** "7/10". */
  date: string;
  href: string;
  selected: boolean;
  /** Some match of the day misses its result: red text and a red dot. */
  missingResult: boolean;
  /** Today in Mendoza: where the strip scrolls when "Todos" is selected. */
  today: boolean;
  /** "Miércoles 7/10", plus ", falta cargar resultados" on a red day. */
  label: string;
};

/** The day strip: "Todos", then one chip per day with matches. */
export type DayStrip = { all: AllDaysChip; days: DayChip[] };

/** One option of the Categoría select; `id` is empty for "Todas". */
export type CategoryOption = {
  id: string;
  label: string;
  /** The list with this category, for the inline script. */
  href: string;
  selected: boolean;
};

/**
 * The Categoría select, a GET form that keeps the other filters as hidden
 * fields (so it works without JavaScript).
 */
export type CategoryFilter = {
  action: string;
  hidden: { name: string; value: string }[];
  options: CategoryOption[];
};

/** The "Falta resultado (N)" toggle. */
export type MissingToggle = {
  /** "Falta resultado (3)". */
  label: string;
  /** Matches missing their result in the current day and category. */
  count: number;
  /** The list with the toggle flipped. */
  href: string;
  pressed: boolean;
};

/** The filter bar of the matches page. */
export type MatchFilterBar = {
  strip: DayStrip;
  category: CategoryFilter;
  /** Shown only with N > 0, or while on (so it can be turned off). */
  missing?: MissingToggle;
  /** "Limpiar filtros": Categoría and the toggle off, the day kept. */
  clearHref?: string;
};

/** What the list shows, by the button rule. */
export type MatchesList = {
  /** "Agregar partido", with the filtered category and day preselected. */
  add: RowEdit;
  /** Every match of the tournament, before filtering. */
  total: number;
  /** None when the tournament has no matches. */
  filters?: MatchFilterBar;
  groups: MatchDayGroup[];
  /** The list with the same day and no other filter. */
  clearHref: string;
};

/**
 * The match actions of the panel user on this tournament: adding a match,
 * and opening a match's result screen (its card's link; the screen links
 * on to the edit page).
 */
export type MatchActions = { add: ButtonState; result: ButtonState };

export { A_DEFINIR, resultText };
export const NO_DATE = "Sin fecha";
export const MISSING_DAY_NOTE = "falta cargar resultados";

/**
 * The filters as the page applies them: a day or category with no match in
 * the tournament (unknown, or its last match moved) is ignored; no day (or
 * an ignored one) means the default day (`defaultDay`). `day` is the day
 * shown (`undefined` for every day); `written` is how links write the
 * filters: the day shown, or "Todos" spelled out (`dia=todos`) when every
 * day is shown but the default would be today. Pure.
 */
export function effectiveFilters(
  requested: MatchFilters,
  context: {
    days: readonly string[];
    categoriesWithMatches: ReadonlySet<string>;
    /** `defaultDay` for this tournament now. */
    fallback: string | undefined;
  }
): { day: string | undefined; written: MatchFilters } {
  const { days, categoriesWithMatches, fallback } = context;
  const asked = requested.day;
  const day =
    asked === ALL_DAYS
      ? undefined
      : asked && days.includes(asked)
        ? asked
        : fallback;
  const writtenDay = day ?? (fallback ? ALL_DAYS : undefined);
  return {
    day,
    written: {
      ...(writtenDay && { day: writtenDay }),
      ...(requested.categoryId &&
        categoriesWithMatches.has(requested.categoryId) && {
          categoryId: requested.categoryId,
        }),
      ...(requested.missing && { missing: true }),
    },
  };
}

/** The list's order: by date and time (undated last), then number. */
export const byDateAndTime = (
  a: Pick<MatchAdminEntry, "scheduledAt" | "number">,
  b: Pick<MatchAdminEntry, "scheduledAt" | "number">
) =>
  Number(a.scheduledAt === null) - Number(b.scheduledAt === null) ||
  (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "") ||
  a.number - b.number;

/** The days with matches, in order (undated matches have none). */
export const matchDays = (matches: readonly FilteredFacts[]) =>
  [...new Set(matches.flatMap(m => dayOf(m.scheduledAt) ?? []))].sort();

/**
 * The filters exactly as the list applied them, from the same matches:
 * stale or unknown values ignored, and no day resolved to the default
 * (`defaultDay`) at `now` (Mendoza local time). A save resolves them before
 * deciding which filters would hide the saved match, so an absent `dia`
 * that opened on today counts as today. Pure.
 */
export function resolveFilters(
  tournament: Pick<TournamentAdminRecord, "status">,
  matches: readonly FilteredFacts[],
  requested: MatchFilters,
  now: string
): { day: string | undefined; written: MatchFilters; fallback?: string } {
  const days = matchDays(matches);
  const fallback = defaultDay(tournament.status, days, now.slice(0, 10));
  return {
    ...effectiveFilters(requested, {
      days,
      categoriesWithMatches: new Set(matches.map(m => m.categoryId)),
      fallback,
    }),
    ...(fallback && { fallback }),
  };
}

/**
 * The day strip: "Todos" and one chip per day with matches, each a link that
 * keeps Categoría and the toggle. A day with a match missing its result
 * (any category) is red, and says so in its name. Pure.
 */
export function dayStrip(
  slug: TournamentRef,
  matches: readonly FilteredFacts[],
  days: readonly string[],
  filters: { day: string | undefined; written: MatchFilters },
  context: {
    fallback: string | undefined;
    today: string;
    forgotten: Forgotten;
  }
): DayStrip {
  const { fallback, today, forgotten } = context;
  const keep = { ...filters.written };
  const redDays = new Set(
    matches.flatMap(m =>
      forgotten.has(m.id) ? (dayOf(m.scheduledAt) ?? []) : []
    )
  );
  return {
    all: {
      href: matchesPath(slug, {
        ...keep,
        day: fallback ? ALL_DAYS : undefined,
      }),
      selected: filters.day === undefined,
    },
    days: days.map(day => {
      const { weekday, date } = dayChipParts(day);
      const missingResult = redDays.has(day);
      return {
        day,
        weekday,
        date,
        href: matchesPath(slug, { ...keep, day }),
        selected: filters.day === day,
        missingResult,
        today: day === today,
        label: missingResult
          ? `${dayButtonLabel(day)}, ${MISSING_DAY_NOTE}`
          : dayButtonLabel(day),
      };
    }),
  };
}

/**
 * The "Falta resultado (N)" toggle: N counts the matches missing their
 * result in the current day and category. Shown only with N > 0, or while
 * on, so it can be turned off. Pure.
 */
export function missingToggle(
  slug: TournamentRef,
  matches: readonly FilteredFacts[],
  written: MatchFilters,
  forgotten: Forgotten
): MissingToggle | undefined {
  const count = matches.filter(
    matchesFilter({ ...written, missing: true }, forgotten)
  ).length;
  const pressed = Boolean(written.missing);
  if (count === 0 && !pressed) return undefined;
  return {
    label: `Falta resultado (${count})`,
    count,
    href: matchesPath(slug, { ...written, missing: !pressed || undefined }),
    pressed,
  };
}

/**
 * "Limpiar filtros": Categoría and the toggle off, the day kept. Only when
 * either is on. Pure.
 */
export function clearFiltersHref(
  slug: TournamentRef,
  written: MatchFilters
): string | undefined {
  if (!written.categoryId && !written.missing) return undefined;
  return matchesPath(slug, { day: written.day });
}

/**
 * The matches page's list: the filter bar (the day strip, the Categoría
 * select, the "Falta resultado" toggle) and the filtered matches grouped by
 * day, in date, time and number order (undated last, only under "Todos").
 * `matches` is every match of the tournament ("Falta resultado" depends on
 * all of them); `now` is Mendoza's local time (`mendozaNow`), for today.
 * Pure.
 */
export function matchesList(
  tournament: Pick<TournamentAdminRecord, "slug" | "status" | "kind">,
  matches: readonly MatchAdminEntry[],
  categories: readonly Category[],
  stages: readonly MatchStage[],
  requested: MatchFilters,
  actions: MatchActions,
  now: string,
  /** The panel role: a finished tournament is locked but for the admin. */
  role?: PanelRole
): MatchesList {
  // The links stay in the tournament's own section (its kind).
  const slug: TournamentRef = tournament;
  const today = now.slice(0, 10);
  const locked =
    tournamentLock(tournament, kindOf(tournament), role) !== undefined;
  const categoryName = (id: string) =>
    categories.find(c => c.id === id)?.name ?? id;
  const ordered = [...matches].sort(byDateAndTime);
  const forgotten = forgottenMatches(matches, today);
  const days = matchDays(ordered);
  const withMatches = new Set(ordered.map(m => m.categoryId));
  const { fallback, ...effective } = resolveFilters(
    tournament,
    ordered,
    requested,
    now
  );
  const { written } = effective;

  const filters: MatchFilterBar | undefined = ordered.length
    ? {
        strip: dayStrip(slug, ordered, days, effective, {
          fallback,
          today,
          forgotten,
        }),
        category: {
          action: matchesPath(slug),
          hidden: [
            ...(written.day
              ? [{ name: FILTER_KEYS.day, value: written.day }]
              : []),
            ...(written.missing
              ? [{ name: FILTER_KEYS.missing, value: MISSING_ON }]
              : []),
          ],
          options: [
            { id: "", label: "Todas" },
            ...categories
              .filter(c => withMatches.has(c.id))
              .map(c => ({ id: c.id, label: c.name })),
          ].map(option => ({
            ...option,
            href: matchesPath(slug, {
              ...written,
              categoryId: option.id || undefined,
            }),
            selected: (written.categoryId ?? "") === option.id,
          })),
        },
        missing: missingToggle(slug, ordered, written, forgotten),
        clearHref: clearFiltersHref(slug, written),
      }
    : undefined;

  const row = (match: MatchAdminEntry): MatchRowModel =>
    matchRow(match, {
      categoryName: categoryName(match.categoryId),
      stage: stages.find(s => s.id === match.stageId),
      edit: rowEdit(
        actions.result,
        resultPath(slug, match.id, written),
        locked
      ),
      missingResult: forgotten.has(match.id),
    });

  const groups: MatchDayGroup[] = [];
  for (const match of ordered.filter(matchesFilter(written, forgotten))) {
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
    add: rowEdit(actions.add, newMatchPath(slug, written), locked),
    total: matches.length,
    ...(filters && { filters }),
    groups,
    clearHref: matchesPath(slug, { day: written.day }),
  };
}

export type MatchesPageView =
  | {
      tournament: TournamentAdminRecord;
      /** A limit on the whole tournament, shown once at the top. */
      lockNotice?: string;
      /** For the admin, once it finished: corrections are checked again. */
      finishedNote?: string;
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
    result: buttonState(
      permissionFor(panel, { type: "enter-result" }, tournament)
    ),
  };
}

/**
 * The matches page: every match of the tournament by day, filtered by the
 * URL query. Reads the matches once (with their side names), plus the
 * categories and stages for their names.
 */
export async function matchesPage(
  options: PlayPageOptions
): Promise<PageResult<MatchesPageView>> {
  const { panel } = options;
  if (!permissionFor(panel, { type: "view-tournament-list" }).allowed) {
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
      options.pairs.categories(tournament.slug),
      options.matches.stages(),
    ]);
  } catch (error) {
    logFailure(options.log ?? defaultLog, "matches (reading)", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }

  const query = new URL(options.request.url).searchParams;
  const lockNotice = tournamentLock(
    tournament,
    kindOf(tournament),
    panel?.role
  );
  const note = finishedNote(tournament, kindOf(tournament), panel?.role);
  const notice = noticeOf(query);
  const now = mendozaNow(options.now);
  const moved = notice
    ? movedNotes(
        query,
        matches,
        categories,
        forgottenMatches(matches, now.slice(0, 10))
      )
    : [];
  return {
    kind: "render",
    status: 200,
    view: {
      tournament,
      ...(lockNotice && { lockNotice }),
      ...(note && { finishedNote: note }),
      list: matchesList(
        tournament,
        matches,
        categories,
        stages,
        readMatchFilters(query),
        matchActionsFor(panel, tournament),
        now,
        panel?.role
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
 * The hidden field that confirms other pairs on a match with a result in a
 * finished tournament (issue 30): the confirmed sides, `<sideA>-<sideB>`,
 * so a different choice asks again.
 */
export const CONFIRM_SIDES_FIELD = "confirmarParejas";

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
      /**
       * Other pairs on a match with a result, in a finished tournament
       * (issue 30): the stored sets stay, so the page names who wins with
       * the new sides and asks to confirm (`value` goes back in
       * {@link CONFIRM_SIDES_FIELD}). Nothing was written.
       */
      confirmSides?: { value: string; warning: string };
      /**
       * A correction to a finished tournament that would fail the finish
       * checks (issue 30): nothing was written; what would be wrong.
       */
      finishProblems?: string[];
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
  options: PlayPageOptions,
  slug: string
): Promise<MatchData> {
  const [matches, categories, stages, pairs] = await Promise.all([
    options.matches.list(slug),
    options.pairs.categories(slug),
    options.matches.stages(),
    options.matches.pairOptions(slug),
  ]);
  return { matches, categories, stages, pairs };
}

/** The common start of a match page: permission, tournament, refusal, data. */
async function startMatchPage(
  options: PlayPageOptions,
  type: "add-match" | "edit-match",
  back: (tournament: TournamentAdminRecord) => string
): Promise<
  | { done: PageResult<MatchPageView> }
  | { done?: undefined; tournament: TournamentAdminRecord; data: MatchData }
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
const todayOf = (options: PlayPageOptions) => options.today ?? mendozaToday();

const stateOf = (
  options: PlayPageOptions,
  tournament: Pick<TournamentAdminRecord, "status">,
  data: MatchData,
  editing?: MatchAdminEntry
): MatchState => ({
  // Only the admin gets this far in a finished tournament: a correction.
  ...(tournament.status === "finished" && { finished: true }),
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

export const seenOf = (match: MatchAdminEntry): MatchSeen => ({
  version: match.version,
  updatedAt: match.updatedAt ?? "",
  number: match.number,
});

export const sameSeen = (
  seen: MatchSeen | undefined,
  match: MatchAdminEntry
) => {
  const now = seenOf(match);
  return (
    seen !== undefined &&
    seen.version === now.version &&
    seen.updatedAt === now.updatedAt &&
    seen.number === now.number
  );
};

export const guardOf = (seen: MatchSeen): MatchGuard => ({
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
  slug: TournamentRef,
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
  /** The new sides the user confirmed on a match with a result, if any. */
  confirmedSides: string;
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
    confirmedSides: field(CONFIRM_SIDES_FIELD),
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
  options: PlayPageOptions,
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
        tournament,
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
          href: tournamentCategoryPath(tournament, category.id),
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
    catalog: matchCatalog(tournament, data.categories, data.pairs),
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
  options: PlayPageOptions
): Promise<PageResult<MatchPageView>> {
  const { request, log = defaultLog } = options;
  const filters = readMatchFilters(new URL(request.url).searchParams);
  const back = (t: TournamentAdminRecord) => matchesPath(t, filters);
  const start = await startMatchPage(options, "add-match", back);
  const day = filterDay(filters);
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
        scheduledAt: day ? filterStart(day) : "",
        sideA: "",
        sideB: "",
        note: "",
      };
  const dayFromFilter =
    day !== undefined && values.scheduledAt.trim() === filterStart(day);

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
      errors: inKindWords(errors, tournament),
      failure,
      ...(confirmRepeat && { confirmRepeat }),
      back: back(tournament),
    },
  });
  if (!posted || posted.refresh) return render(200, []);

  const check = checkMatch(values, stateOf(options, tournament, data));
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
  const now = mendozaNow(options.now);
  const match = {
    id: outcome.created,
    scheduledAt: check.value.scheduledAt,
    categoryId: check.value.categoryId,
    sets: null,
  };
  return {
    kind: "redirect",
    location: returnToMatches(
      tournament,
      resolveFilters(tournament, data.matches, filters, now).written,
      "added",
      { match, forgotten: forgottenAfter(data.matches, match, now) }
    ),
  };
}

/**
 * The forgotten matches once `saved` is stored: the matches the page already
 * read, with the saved one as it is now (`now` is Mendoza's local time).
 */
const forgottenAfter = (
  matches: readonly FilteredFacts[],
  saved: FilteredFacts,
  now: string
): Forgotten =>
  forgottenMatches(
    [...matches.filter(m => m.id !== saved.id), saved],
    now.slice(0, 10)
  );

/** Errors in form order. */
/** The field errors in the words of the tournament's kind. */
const inKindWords = (
  errors: readonly MatchFieldError[],
  tournament: Pick<TournamentAdminRecord, "kind">
): MatchFieldError[] =>
  errors.map(error => ({
    ...error,
    message: forKind(error.message, tournament.kind ?? "federation"),
  }));

const sortErrors = (errors: MatchFieldError[]) =>
  errors.sort(
    (a, b) => MATCH_FIELDS.indexOf(a.field) - MATCH_FIELDS.indexOf(b.field)
  );

/** The match of the URL among the tournament's matches, if any. */
const matchOf = (options: PlayPageOptions, data: MatchData) => {
  const id = /^[1-9][0-9]{0,15}$/.test(options.matchId ?? "")
    ? Number(options.matchId)
    : undefined;
  return data.matches.find(match => match.id === id);
};

/** A stored match's sides, by pair id. */
const storedSides = (match: MatchAdminEntry) => ({
  sideA: match.sideA?.pairId ?? null,
  sideB: match.sideB?.pairId ?? null,
});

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
  options: PlayPageOptions
): Promise<PageResult<MatchPageView>> {
  const { request, panel, log = defaultLog } = options;
  const filters = readMatchFilters(new URL(request.url).searchParams);
  const back = (t: TournamentAdminRecord) => matchesPath(t, filters);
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
  // A correction to a finished tournament (issue 30) may change the sides
  // of a match with a result; otherwise they stay as stored.
  const locked =
    hasResult && tournament.status !== "finished"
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
    confirmRepeat?: { matchId: number; warning: string },
    finishProblems?: string[],
    confirmSides?: { value: string; warning: string }
  ): PageResult<MatchPageView> => ({
    kind: "render",
    status,
    view: {
      step: "form",
      mode: "edit",
      ...(finishProblems && { finishProblems }),
      ...(confirmSides && { confirmSides }),
      tournament,
      matchId: match.id,
      number: match.number,
      ...(seen && { seen }),
      ...formParts(tournament, data, values, "edit"),
      values,
      errors: inKindWords(errors, tournament),
      failure,
      ...(confirmRepeat && { confirmRepeat }),
      ...(match.sets && { result: resultText(match.sets) }),
      ...(locked && { locked }),
      delete: rowEdit(
        deleteState,
        deleteMatchPath(tournament, match.id, filters),
        false
      ),
      back: back(tournament),
    },
  });
  if (!posted || posted.refresh) return render(200, []);

  // Someone changed the match since this form was opened, or the id now
  // belongs to another match (a deleted newest id is reused): write nothing.
  if (!sameSeen(posted.seen, match)) return render(409, [], "changed");

  const check = checkMatch(values, stateOf(options, tournament, data, match));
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

  // New sides on a match with a result, in a finished tournament (owner,
  // 2026-12-18). Sets are stored from side A's view: a swap of the same
  // two pairs writes them inverted, so the same pair still wins; another
  // pair keeps them, so the page first names who wins and asks to confirm.
  const sides = { sideA: check.value.sideA, sideB: check.value.sideB };
  const sidesChange =
    tournament.status === "finished" && match.sets
      ? sideChange(storedSides(match), sides)
      : "same";
  if (sidesChange === "replace") {
    const value = `${sides.sideA ?? ""}-${sides.sideB ?? ""}`;
    if (posted.confirmedSides !== value) {
      const winner = setWinner(match.sets ?? []);
      const pairId =
        winner === "a" ? sides.sideA : winner === "b" ? sides.sideB : null;
      const name = data.pairs.find(pair => pair.id === pairId)?.name;
      return render(409, [], undefined, undefined, undefined, {
        value,
        warning: replacementWarning(winner && name),
      });
    }
  }

  const finished = await checkFinishedChange(options, tournament, {
    kind: "edit-match",
    id: match.id,
    categoryId: check.value.categoryId,
    stageId: check.value.stageId,
    zone: check.value.zone,
    ...sides,
  });
  if (!finished.ok)
    return "failure" in finished
      ? render(503, [], "save")
      : render(409, [], undefined, undefined, finished.problems);

  let outcome: "updated" | "conflict" | "not-editable";
  try {
    outcome = await options.matches.update({
      tournamentSlug: slug,
      id: match.id,
      ...guardOf(seenOf(match)),
      ...check.value,
      ...(sidesChange === "swap" &&
        match.sets && { sets: invertSets(match.sets) }),
      updatedBy: panel?.user.id ?? "",
      ...finished.write,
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
  const now = mendozaNow(options.now);
  const saved = {
    id: match.id,
    scheduledAt: check.value.scheduledAt,
    categoryId: check.value.categoryId,
    sets: match.sets,
  };
  return {
    kind: "redirect",
    location: returnToMatches(
      tournament,
      resolveFilters(tournament, data.matches, filters, now).written,
      sidesChange === "swap" ? "saved-swapped" : "saved",
      { match: saved, forgotten: forgottenAfter(data.matches, saved, now) }
    ),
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
      /** Refused: what a finished tournament would lack (issue 30). */
      finishProblems?: string[];
    }
  | { tournament: TournamentAdminRecord; refused: string; back: string }
  | { failure: "load" };

/**
 * "Borrar partido": a confirmation, then the delete. Only a match without a
 * result (`can`, and again in the statement); a match with a result is
 * never deleted. Goes back to the filtered list.
 */
export async function deleteMatchPage(
  options: PlayPageOptions
): Promise<PageResult<DeleteMatchView>> {
  const { request, panel, log = defaultLog } = options;
  if (!permissionFor(panel, { type: "view-tournament-list" }).allowed) {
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
        back: matchesPath(tournament, filters),
      },
    };
  }

  // The list of the whole tournament: a missing result depends on the
  // other matches.
  const row = matchesList(
    tournament,
    data.matches,
    data.categories,
    data.stages,
    { day: ALL_DAYS },
    { add: { state: "hidden" }, result: { state: "hidden" } },
    mendozaNow(options.now)
  )
    .groups.flatMap(group => group.rows)
    .find(({ id }) => id === match.id)!;
  const render = (
    status: number,
    failure?: "notDeleted" | "deleteFailed",
    finishProblems?: string[]
  ): PageResult<DeleteMatchView> => ({
    kind: "render",
    status,
    view: {
      tournament,
      match: row,
      seen: seenOf(match),
      cancel: editMatchPath(tournament, match.id, filters),
      failure,
      ...(finishProblems && { finishProblems }),
    },
  });
  if (!isPost(request)) return render(200);

  const posted = await readMatchPost(request);
  if (!sameSeen(posted.seen, match)) return render(409, "notDeleted");
  const finished = await checkFinishedChange(options, tournament, {
    kind: "delete-match",
    id: match.id,
  });
  if (!finished.ok)
    return "failure" in finished
      ? render(503, "deleteFailed")
      : render(409, undefined, finished.problems);
  let outcome: "deleted" | "not-deletable";
  try {
    outcome = await options.matches.delete({
      tournamentSlug: slug,
      id: match.id,
      ...guardOf(seenOf(match)),
      ...finished.write,
    });
  } catch (error) {
    logFailure(log, "delete match", error);
    return render(503, "deleteFailed");
  }
  if (outcome === "not-deletable") return render(409, "notDeleted");
  return {
    kind: "redirect",
    location: returnToMatches(tournament, filters, "deleted"),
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
