import type { ButtonState } from "../access/permissions";

// The refined button rule for screens made of editable rows (label, value,
// "Editar" on the right): the tournament screen now, the pairs and matches
// screens later. Spec, "Decisions for the live federation tournament",
// "Button rule".
//
// - A limit on the whole record (a finished tournament) is shown once, as a
//   notice at the top, and no row gets an "Editar" at all.
// - A limit on one row only (the scoring of a tournament in progress) shows
//   that row's "Editar" disabled, with the reason under the row.
// - An action the role can never do is not rendered.

/** What a row shows on its right. */
export type RowEdit =
  | { kind: "link"; href: string }
  | { kind: "disabled"; reason: string }
  | { kind: "none" };

/** One editable fact of a screen. */
export type EditableRowModel = {
  /** Unique on the screen; the row's reason is tied to it. Defaults to the label. */
  id?: string;
  /** Shown above (or beside) the value; empty for none, as in a list of pairs. */
  label: string;
  value: string;
  /** A second line under the value, such as the targets of each set. */
  detail?: string;
  /** Read after "Editar" by screen readers, such as "club". */
  editName: string;
  edit: RowEdit;
};

/**
 * The row's "Editar", from its button state and whether the whole record is
 * locked (then the screen shows the lock once and no row has an "Editar").
 */
export function rowEdit(
  state: ButtonState,
  href: string,
  locked: boolean
): RowEdit {
  if (locked || state.state === "hidden") return { kind: "none" };
  if (state.state === "disabled")
    return { kind: "disabled", reason: state.reason };
  return { kind: "link", href };
}
