import { isoYear } from "./archived-tournament.js";
import { categoryChange, type OrderedCategory } from "./categories.js";

// A player's official category and position, as the admin edits them: two
// more fields of the player form (owner decision, 2026-12-08). The admin
// picks the category and the position; the history rows behind them are
// planned here, and are not edited one by one. A category change is dated
// today (Mendoza); there is no date field. Older rows are corrected by hand,
// outside the admin.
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
  /** Changes the category of the latest row, dated today (key `since`). */
  | { kind: "update"; since: string; categoryId: string }
  /** Deletes the latest row, dated today: a same-day undo. */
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
 * What a save changes, for the confirmation. Absent: unchanged. Category
 * `mode`: absent for a change from `fromId` (undefined for a first
 * category) to `toId` from today; `"replace"` when the player's only row,
 * recorded today, gets another category; `"revert"` when the row recorded
 * today (`fromId`) is deleted, back to the category before it (`toId`).
 */
export type OfficialChanges = {
  category?: {
    fromId?: string;
    toId: string;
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
  position: string;
};

export type OfficialField = "categoryId" | "position";

export type OfficialFieldError = { field: OfficialField; message: string };

export type OfficialPlan =
  | { ok: true; writes: OfficialWrites; changes: OfficialChanges }
  | { ok: false; errors: OfficialFieldError[] };

export const OFFICIAL_MESSAGES = {
  categoryRequired: "Elegí la categoría.",
  categoryUnknown: "Esa categoría no está en la lista. Elegí una de la lista.",
  categoryStartsLater: (date: string, category: string) =>
    `Figura en ${category} a partir del ${date}, así que la categoría no se puede cambiar hasta ese día.`,
  positionRequired: "Elegí Delantero o Zaguero.",
  positionInvalid: "Elegí Delantero o Zaguero.",
} as const;

/** `YYYY-MM-DD` as `DD/MM/YYYY`, as the admin shows dates. */
export function displayDate(isoDate: string): string {
  return isoDate.split("-").reverse().join("/");
}

const isPosition = (value: string): value is PositionValue =>
  (POSITIONS as readonly string[]).includes(value);

/**
 * The position row in effect in `year`, as `positionIn` reads it: the
 * latest one on or before it, or the first row when `year` is before all
 * of them (the first row holds from the beginning).
 */
export function positionRowIn(
  positions: readonly PositionRow[],
  year: number
): PositionRow | undefined {
  const ordered = [...positions].sort((a, b) => a.year - b.year);
  return ordered.filter(row => row.year <= year).at(-1) ?? ordered[0];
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
  const ordered = [...history].sort((a, b) => a.since.localeCompare(b.since));
  const latest = ordered.at(-1);
  const previous = ordered.at(-2);
  const error = (message: string) => [
    { field: "categoryId" as const, message },
  ];

  if (!categoryId) {
    // "Sin categoría" is only offered while the player has none.
    return latest ? error(OFFICIAL_MESSAGES.categoryRequired) : {};
  }
  if (!categories.some(category => category.id === categoryId)) {
    return error(OFFICIAL_MESSAGES.categoryUnknown);
  }
  if (latest?.categoryId === categoryId) return {};

  const insert = { kind: "insert", row: { since: today, categoryId } } as const;
  if (!latest) return { write: insert, change: { toId: categoryId } };
  // The admin only dates rows today, so a later row can only come from
  // imported data. A row from today would not take effect before it.
  if (latest.since > today) {
    const name =
      categories.find(category => category.id === latest.categoryId)?.name ??
      latest.categoryId;
    return error(
      OFFICIAL_MESSAGES.categoryStartsLater(displayDate(latest.since), name)
    );
  }
  if (latest.since < today) {
    return {
      write: insert,
      change: { fromId: latest.categoryId, toId: categoryId },
    };
  }
  // The latest row is from today: change it rather than add a second row on
  // the same day. Back to the category before it is a same-day undo, which
  // deletes the row, so the history never holds two consecutive rows with
  // the same category.
  if (previous?.categoryId === categoryId) {
    return {
      write: { kind: "delete", since: today },
      change: { fromId: latest.categoryId, toId: categoryId, mode: "revert" },
    };
  }
  const update = { kind: "update", since: today, categoryId } as const;
  // With a row before it, the result is a change from that row's category
  // today; without one, the player's only row gets another category.
  return previous
    ? {
        write: update,
        change: { fromId: previous.categoryId, toId: categoryId },
      }
    : {
        write: update,
        change: {
          fromId: latest.categoryId,
          toId: categoryId,
          mode: "replace",
        },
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
  // removed rather than repeated. Without a row before this year,
  // `positionRowIn` falls back to the first row, which can be this year's
  // own row; its position is `current`'s, which differs from `typed` here,
  // so that fallback never deletes and the change is an upsert.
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
 * "Today" and "this year" are Mendoza's.
 *
 * - Category unchanged: nothing.
 * - Category changed: a new row from today. If the latest row is already
 *   from today, that row changes instead; going back to the category before
 *   it deletes the row (a same-day undo). Older rows are never touched.
 * - Position changed: this year's row is written; going back to the
 *   previous year's position deletes this year's row.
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
 * Said of a first category or position: the first row holds from the
 * beginning (see `categoryOn`, `positionIn`).
 */
const FIRST_ROW_NOTE = "También cuenta para los torneos anteriores.";

/**
 * The confirmation of a category change: what is recorded (an ascenso or
 * descenso, derived from `sortOrder`) and what it means. See
 * `OfficialChanges` for `mode`.
 */
export function categoryConfirmation(
  change: { from?: string; to: string; mode?: "replace" | "revert" },
  categories: readonly OrderedCategory[]
): [string, string] {
  const kind = categoryChange(change.from, change.to, categories);
  const what =
    change.from === undefined
      ? `Vas a registrar la categoría ${change.to}. ${FIRST_ROW_NOTE}`
      : change.mode === "revert"
        ? `Vas a deshacer el cambio a ${change.from} registrado hoy. Vuelve a figurar en ${change.to}.`
        : change.mode === "replace"
          ? `Vas a corregir la categoría registrada hoy: pasa de ${change.from} a ${change.to}.`
          : kind === "none"
            ? `Vas a cambiar la categoría de ${change.from} a ${change.to} a partir de hoy.`
            : `Vas a registrar un ${kind} de ${change.from} a ${change.to} a partir de hoy.`;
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
      ? `Vas a registrar la posición ${to}. ${FIRST_ROW_NOTE}`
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
            mode: changes.category.mode,
          },
          categories
        )
      : []),
    ...(changes.position ? positionConfirmation(changes.position) : []),
  ];
}
