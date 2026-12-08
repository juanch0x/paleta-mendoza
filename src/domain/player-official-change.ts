import { isoYear } from "./archived-tournament.js";
import { categoryChange, type OrderedCategory } from "./categories.js";

// A player's official category and position, as the admin edits them: two
// more fields of the player form (owner decision, 2026-12-08). The admin
// picks the category (and the date it starts) and the position; the history
// rows behind them are written here, and are not edited one by one.
//
// A category changes once a year or once ever, and a position holds from
// its year on (see `positionIn`), so a save usually writes nothing. Pure
// functions: the stored rows and today come in, the writes to make (or the
// field errors) come out. Messages are UI copy (Spanish).

/** A row of `player_categories`: the category in effect from `since`. */
export type CategoryRow = { since: string; categoryId: string };

export const POSITIONS = ["delantero", "zaguero"] as const;
export type PositionValue = (typeof POSITIONS)[number];

/** A row of `player_positions`: the position from `year` on. */
export type PositionRow = { year: number; position: PositionValue };

/** How the admin shows a position. */
export const POSITION_LABELS: Record<PositionValue, string> = {
  delantero: "Delantero",
  zaguero: "Zaguero",
};

/** A category the form offers. */
export type CategoryOption = OrderedCategory & { id: string };

/** The write to the category history. Older rows are never touched. */
export type CategoryWrite =
  | { kind: "insert"; row: CategoryRow }
  /** Changes the latest row (its key is `since`): its date or category. */
  | { kind: "update"; since: string; row: CategoryRow }
  /** Deletes the latest row: the admin went back to the previous category. */
  | { kind: "delete"; since: string };

/** The write to the positions. */
export type PositionWrite =
  | { kind: "upsert"; row: PositionRow }
  /** Deletes this year's row: it repeated the previous year's position. */
  | { kind: "delete"; year: number };

export type OfficialWrites = {
  category?: CategoryWrite;
  position?: PositionWrite;
};

/**
 * What a save changes, for the confirmation. Absent: unchanged. `mode`:
 * absent for a new row; `"replace"` when the latest row (dated `since`)
 * gets another category; `"revert"` when the latest row is deleted to go
 * back to the category (or position) before it.
 */
export type OfficialChanges = {
  category?: {
    fromId?: string;
    toId: string;
    since: string;
    mode?: "replace" | "revert";
  };
  position?: {
    from?: PositionValue;
    to: PositionValue;
    year: number;
    revert?: true;
  };
};

/** The official fields as typed in the player form. */
export type OfficialInput = {
  categoryId: string;
  /** "Desde": the first day of the chosen category. */
  since: string;
  position: string;
};

export type OfficialField = "categoryId" | "since" | "position";

export type OfficialFieldError = { field: OfficialField; message: string };

export type OfficialPlan =
  | { ok: true; writes: OfficialWrites; changes: OfficialChanges }
  | { ok: false; errors: OfficialFieldError[] };

export const OFFICIAL_MESSAGES = {
  categoryRequired: "Elegí la categoría.",
  categoryUnknown: "Esa categoría no está en la lista. Elegí una de la lista.",
  sinceRequired: "Elegí desde qué día juega en esa categoría.",
  sinceInvalid:
    "Esa fecha no existe. Elegila en el calendario o escribila como año-mes-día, por ejemplo 2026-08-28.",
  sinceInFuture: "La fecha no puede ser posterior a hoy.",
  sinceNotAfter: (date: string, category: string) =>
    `La fecha tiene que ser posterior al ${date}, cuando empezó en ${category}.`,
  positionRequired: "Elegí Delantero o Zaguero.",
  positionInvalid: "Elegí Delantero o Zaguero.",
} as const;

/** `YYYY-MM-DD` as `DD/MM/YYYY`, as the admin shows dates. */
export function displayDate(isoDate: string): string {
  return isoDate.split("-").reverse().join("/");
}

/**
 * True when `value` is a real calendar date written `YYYY-MM-DD`, as the
 * `player_categories` CHECK requires (no 2026-02-30, no 2026-2-1).
 */
export function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  // Day 0 of the next month is the last day of this one (UTC, no DST).
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const isPosition = (value: string): value is PositionValue =>
  (POSITIONS as readonly string[]).includes(value);

/** The category row in effect on `date`: the latest one on or before it. */
export function categoryRowOn(
  history: readonly CategoryRow[],
  date: string
): CategoryRow | undefined {
  return [...history]
    .filter(row => row.since <= date)
    .sort((a, b) => a.since.localeCompare(b.since))
    .at(-1);
}

/** The position row in effect in `year`: the latest one on or before it. */
export function positionRowIn(
  positions: readonly PositionRow[],
  year: number
): PositionRow | undefined {
  return [...positions]
    .filter(row => row.year <= year)
    .sort((a, b) => a.year - b.year)
    .at(-1);
}

type Context = {
  categories: readonly CategoryOption[];
  /** The player's stored rows; empty for a new player. */
  history: readonly CategoryRow[];
  positions: readonly PositionRow[];
  /** Today in Mendoza, `YYYY-MM-DD`. */
  today: string;
};

function planCategory(
  input: OfficialInput,
  { categories, history, today }: Context
):
  | { write?: CategoryWrite; change?: OfficialChanges["category"] }
  | OfficialFieldError[] {
  const categoryId = input.categoryId.trim();
  const since = input.since.trim();
  const ordered = [...history].sort((a, b) => a.since.localeCompare(b.since));
  // The latest row, even if it starts after today: the form shows the same
  // one (see `latestCategoryRow`). The admin refuses future dates, so such
  // a row can only come from imported data.
  const latest = ordered.at(-1);
  const previous = ordered.at(-2);
  const nameOf = (id: string) =>
    categories.find(category => category.id === id)?.name ?? id;
  const error = (field: OfficialField, message: string) => [{ field, message }];

  if (!categoryId) {
    // "Sin categoría" is only offered while the player has none.
    return latest
      ? error("categoryId", OFFICIAL_MESSAGES.categoryRequired)
      : {};
  }
  if (!categories.some(category => category.id === categoryId)) {
    return error("categoryId", OFFICIAL_MESSAGES.categoryUnknown);
  }

  const unchanged = latest?.categoryId === categoryId;
  // Same category and "Desde" still the stored date of that row: no write.
  // The edit form loads "Desde" with that date, so any other date, today
  // included, corrects it.
  if (unchanged && (!since || since === latest.since)) return {};

  if (!since) return error("since", OFFICIAL_MESSAGES.sinceRequired);
  if (!isIsoDate(since)) return error("since", OFFICIAL_MESSAGES.sinceInvalid);
  if (since > today) return error("since", OFFICIAL_MESSAGES.sinceInFuture);

  if (unchanged) {
    // Same category, new date: corrects the date of the current row. It
    // must stay after the row before it.
    if (previous && since <= previous.since) {
      return error(
        "since",
        OFFICIAL_MESSAGES.sinceNotAfter(
          displayDate(previous.since),
          nameOf(previous.categoryId)
        )
      );
    }
    return {
      write: {
        kind: "update",
        since: latest.since,
        row: { since, categoryId },
      },
    };
  }

  const change = { fromId: latest?.categoryId, toId: categoryId, since };
  if (!latest)
    return { write: { kind: "insert", row: { since, categoryId } }, change };
  if (since < latest.since) {
    return error(
      "since",
      OFFICIAL_MESSAGES.sinceNotAfter(
        displayDate(latest.since),
        nameOf(latest.categoryId)
      )
    );
  }
  if (since > latest.since) {
    return { write: { kind: "insert", row: { since, categoryId } }, change };
  }
  // Same date as the current row: change that row. Going back to the
  // category before it undoes the change instead (deletes the row), so the
  // history never holds two consecutive rows with the same category.
  if (previous?.categoryId === categoryId) {
    return {
      write: { kind: "delete", since: latest.since },
      change: { ...change, mode: "revert" },
    };
  }
  return {
    write: { kind: "update", since: latest.since, row: { since, categoryId } },
    change: { ...change, mode: "replace" },
  };
}

function planPosition(
  input: OfficialInput,
  { positions, today }: Context
):
  | { write?: PositionWrite; change?: OfficialChanges["position"] }
  | OfficialFieldError[] {
  const typed = input.position.trim();
  const year = isoYear(today);
  const current = positionRowIn(positions, year);

  if (!typed) {
    // "Sin posición" is only offered while the player has none.
    return current
      ? [{ field: "position", message: OFFICIAL_MESSAGES.positionRequired }]
      : {};
  }
  if (!isPosition(typed)) {
    return [{ field: "position", message: OFFICIAL_MESSAGES.positionInvalid }];
  }
  if (current?.position === typed) return {};

  const change = { from: current?.position, to: typed, year };
  // A row for this year that goes back to the previous year's position is
  // removed rather than repeated.
  const before = positionRowIn(positions, year - 1);
  if (current?.year === year && before?.position === typed) {
    return {
      write: { kind: "delete", year },
      change: { ...change, revert: true },
    };
  }
  return { write: { kind: "upsert", row: { year, position: typed } }, change };
}

/** The latest category row, which the edit form shows and the planner changes. */
export function latestCategoryRow(
  history: readonly CategoryRow[]
): CategoryRow | undefined {
  return [...history].sort((a, b) => a.since.localeCompare(b.since)).at(-1);
}

/**
 * The writes a player save makes to the category history and positions,
 * or the field errors. Compares with the stored rows (not with what the form
 * showed), so a save that leaves both fields as they are writes nothing.
 *
 * - Category unchanged, "Desde" still the latest row's date: nothing.
 * - Category unchanged, new "Desde": corrects the current (latest) row's
 *   date, which must stay after the row before it.
 * - Category changed: a new row from "Desde", which must be after the
 *   current row's date; on the current row's own date that row changes
 *   instead, and going back to the category before it deletes the row.
 * - Position changed: the row of this year (Mendoza) is written.
 */
export function planOfficialChange(
  input: OfficialInput,
  context: Context
): OfficialPlan {
  const category = planCategory(input, context);
  const position = planPosition(input, context);
  const errors = [
    ...(Array.isArray(category) ? category : []),
    ...(Array.isArray(position) ? position : []),
  ];
  if (errors.length || Array.isArray(category) || Array.isArray(position)) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    writes: {
      ...(category.write && { category: category.write }),
      ...(position.write && { position: position.write }),
    },
    changes: {
      ...(category.change && { category: category.change }),
      ...(position.change && { position: position.change }),
    },
  };
}

// ------------------------------------------------- confirmation texts

/**
 * The confirmation of a category change: what is recorded (an ascenso or
 * descenso, derived from `sortOrder`) and what it means.
 */
export function categoryConfirmation(
  change: {
    from?: string;
    to: string;
    since: string;
    mode?: "replace" | "revert";
  },
  categories: readonly OrderedCategory[]
): [string, string] {
  const date = displayDate(change.since);
  const kind = categoryChange(change.from, change.to, categories);
  const what =
    change.from === undefined
      ? `Vas a registrar la categoría ${change.to} desde el ${date}.`
      : change.mode === "revert"
        ? `Vas a deshacer el cambio a ${change.from} (se borra el registro del ${date}). Vuelve a figurar en ${change.to}.`
        : change.mode === "replace"
          ? `Vas a corregir el registro del ${date}: pasa de ${change.from} a ${change.to}.`
          : kind === "none"
            ? `Vas a cambiar la categoría de ${change.from} a ${change.to} desde el ${date}.`
            : `Vas a registrar un ${kind} de ${change.from} a ${change.to} desde el ${date}.`;
  return [
    what,
    "Esto queda guardado en el historial del jugador y cambia en qué tabla anual aparece. Cambiá la categoría solo si el jugador ascendió o descendió.",
  ];
}

/** The confirmation of a position change. */
export function positionConfirmation(change: {
  from?: PositionValue;
  to: PositionValue;
  year: number;
  revert?: true;
}): [string, string] {
  const to = POSITION_LABELS[change.to];
  const what =
    change.from === undefined
      ? `Vas a registrar la posición ${to} desde ${change.year}.`
      : change.revert
        ? `Vas a deshacer el cambio a ${POSITION_LABELS[change.from]} (se borra el registro de ${change.year}). Vuelve a figurar como ${to}.`
        : `Vas a cambiar la posición de ${POSITION_LABELS[change.from]} a ${to} desde ${change.year}.`;
  return [
    what,
    `Esto queda guardado en el historial del jugador. Cambiá la posición solo al comenzar el año, si el jugador va a jugar de ${change.to} en el circuito de la FMP.`,
  ];
}

/** Every confirmation paragraph of a save's changes, category first. */
export function confirmationParagraphs(
  changes: OfficialChanges,
  categories: readonly CategoryOption[]
): string[] {
  const nameOf = (id: string) =>
    categories.find(category => category.id === id)?.name ?? id;
  return [
    ...(changes.category
      ? categoryConfirmation(
          {
            from:
              changes.category.fromId === undefined
                ? undefined
                : nameOf(changes.category.fromId),
            to: nameOf(changes.category.toId),
            since: changes.category.since,
            mode: changes.category.mode,
          },
          categories
        )
      : []),
    ...(changes.position ? positionConfirmation(changes.position) : []),
  ];
}
